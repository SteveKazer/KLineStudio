#!/usr/bin/env python3
"""KLineStudio <-> AKShare bridge.

AKShare (https://github.com/akfamily/akshare) is a Python library, so a chart
page cannot call it directly. This file is the smallest possible HTTP wrapper
around it: two endpoints, no framework, no database.

    pip install akshare
    python tools/akshare_bridge.py            # listens on 127.0.0.1:8765

Then in the workbench: 设置 → 数据 → 数据来源 = "AKShare 本地服务" →
服务地址 http://127.0.0.1:8765 → 测试连接 → 保存.

Endpoints
    GET /health
        {"ok": true, "engine": "akshare", "version": "1.12.0"}
    GET /kline?symbol=000001&period=1d&adjust=qfq&limit=800
        {"symbol": "...", "period": "1d", "adjust": "qfq",
         "rows": [{"time": 1764547200, "open": .., "high": ..,
                   "low": .., "close": .., "volume": ..}, ...]}

`time` is Unix seconds (UTC). Daily bars point at 00:00 UTC; intraday bars are
the exchange timestamp converted from UTC+8, matching what East Money returns
so the two sources can be mixed without shifting the axis.

Only the standard library plus akshare is used, on purpose: the bridge must be
easy to read and to run on a machine that already has Python.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

try:
    import akshare as ak
except ImportError:  # pragma: no cover - only hit when the user skips pip
    sys.stderr.write(
        "akshare is not installed. Run:  pip install akshare\n"
    )
    raise

CST = timezone(timedelta(hours=8))

# Index codes the workbench ships with. 000001 is both the Shanghai Composite
# and Ping An Bank; inside this app it always means the index, which is why
# these are routed to `index_zh_a_hist` instead of `stock_zh_a_hist`.
INDEX_CODES = {
    "000001", "000016", "000300", "000688", "000852", "000905",
    "399001", "399005", "399006", "399905",
    "sh000001", "sz399001", "sz399006",
}

# akshare returns Chinese column names; map the ones we need.
COLUMNS = {
    "日期": "date", "时间": "date",
    "开盘": "open", "收盘": "close", "最高": "high", "最低": "low",
    "成交量": "volume",
}

PERIOD_RE = re.compile(r"^(\d+)(m|h|d|w|mo|M)$")
ADJUST = {"none": "", "forward": "qfq", "backward": "hfq"}


def unix_of(value, intraday: bool) -> int:
    """`2026-12-03` (daily, UTC midnight) or `2026-12-03 10:35:00` (UTC+8)."""
    if isinstance(value, (int, float)):
        return int(value)
    text = str(value).strip().replace("/", "-")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            parsed = datetime.strptime(text, fmt)
        except ValueError:
            continue
        if intraday or "%H" in fmt:
            return int(parsed.replace(tzinfo=CST).timestamp())
        return int(parsed.replace(tzinfo=timezone.utc).timestamp())
    raise ValueError(f"unrecognised date: {value!r}")


def normalise(frame, intraday: bool) -> list[dict]:
    """DataFrame -> list of OHLC rows, oldest first, numeric only."""
    frame = frame.rename(columns={k: v for k, v in COLUMNS.items() if k in frame.columns})
    missing = {"date", "open", "high", "low", "close"} - set(frame.columns)
    if missing:
        raise ValueError(f"akshare returned unexpected columns: {list(frame.columns)}")
    rows: list[dict] = []
    for record in frame.to_dict("records"):
        try:
            row = {
                "time": unix_of(record["date"], intraday),
                "open": float(record["open"]),
                "high": float(record["high"]),
                "low": float(record["low"]),
                "close": float(record["close"]),
            }
        except (TypeError, ValueError):
            continue
        volume = record.get("volume")
        try:
            row["volume"] = float(volume) if volume is not None else None
        except (TypeError, ValueError):
            row["volume"] = None
        rows.append(row)
    rows.sort(key=lambda r: r["time"])
    return rows


def merge(rows: list[dict], size: int) -> list[dict]:
    """Combine consecutive bars into one (2m, 4h, 3d, quarter ...)."""
    if size <= 1:
        return rows
    out: list[dict] = []
    for start in range(0, len(rows), size):
        group = rows[start:start + size]
        if not group:
            continue
        volumes = [r["volume"] for r in group if r.get("volume") is not None]
        out.append({
            "time": group[0]["time"],
            "open": group[0]["open"],
            "high": max(r["high"] for r in group),
            "low": min(r["low"] for r in group),
            "close": group[-1]["close"],
            "volume": sum(volumes) if volumes else None,
        })
    return out


def minute_frame(symbol: str, minutes: int, adjust: str):
    """Intraday bars. akshare only serves 1/5/15/30/60; anything else is merged
    from the next smaller native period so every custom period still works."""
    now = datetime.now(CST)
    start = (now - timedelta(days=45)).strftime("%Y-%m-%d 09:30:00")
    end = now.strftime("%Y-%m-%d %H:%M:%S")
    native = [1, 5, 15, 30, 60]
    base = max([n for n in native if n <= minutes] or [1])
    frame = ak.stock_zh_a_hist_min_em(
        symbol=symbol, start_date=start, end_date=end,
        period=str(base), adjust=adjust or "",
    )
    rows = normalise(frame, intraday=True)
    return merge(rows, max(1, minutes // base))


def daily_frame(symbol: str, unit: str, size: int, adjust: str):
    """Daily / weekly / monthly bars, plus the merged multi-period variants."""
    start, end = "19900101", datetime.now(CST).strftime("%Y%m%d")
    code = symbol.lower()
    bare = re.sub(r"^(sh|sz)", "", code)
    if code in INDEX_CODES or bare in INDEX_CODES:
        frame = ak.index_zh_a_hist(
            symbol=symbol[-6:], period=unit, start_date=start, end_date=end,
        )
    else:
        frame = ak.stock_zh_a_hist(
            symbol=symbol[-6:], period=unit, start_date=start, end_date=end,
            adjust=adjust or "",
        )
    return merge(normalise(frame, intraday=False), size)


def klines(symbol: str, period: str, adjust: str, limit: int) -> list[dict]:
    match = PERIOD_RE.match(period)
    if not match:
        raise ValueError(f"unsupported period: {period}")
    size, unit = int(match.group(1)), match.group(2)
    mode = ADJUST.get(adjust, "")

    if unit == "m":
        rows = minute_frame(symbol, size, mode)
    elif unit == "h":
        rows = minute_frame(symbol, size * 60, mode)
    elif unit == "d":
        rows = daily_frame(symbol, "daily", size, mode)
    elif unit == "w":
        rows = daily_frame(symbol, "weekly", size, mode)
    else:  # mo / M
        rows = daily_frame(symbol, "monthly", size, mode)

    return rows[-max(1, min(limit, 5000)):]


class Handler(BaseHTTPRequestHandler):
    server_version = "KLineStudioAKShare/1.0"

    def log_message(self, fmt, *args):  # keep the console readable
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def _send(self, status: int, payload) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        # The browser build calls this from a different origin.
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # CORS preflight
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.end_headers()

    def do_GET(self) -> None:
        url = urlparse(self.path)
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        if url.path in ("/health", "/"):
            self._send(200, {
                "ok": True,
                "engine": "akshare",
                "version": getattr(ak, "__version__", "unknown"),
                "periods": ["1m", "5m", "15m", "30m", "60m", "1h", "4h",
                            "1d", "1w", "1mo"],
            })
            return
        if url.path != "/kline":
            self._send(404, {"ok": False, "error": "unknown path"})
            return

        symbol = (query.get("symbol") or "").strip()
        if not symbol:
            self._send(400, {"ok": False, "error": "symbol is required"})
            return
        try:
            limit = int(query.get("limit") or 800)
        except ValueError:
            limit = 800
        try:
            rows = klines(
                symbol,
                (query.get("period") or "1d").strip(),
                (query.get("adjust") or "none").strip(),
                limit,
            )
        except Exception as err:  # noqa: BLE001 - report the upstream reason
            self._send(502, {"ok": False, "error": f"{type(err).__name__}: {err}"})
            return
        if not rows:
            self._send(404, {"ok": False, "error": f"no bars for {symbol}"})
            return
        self._send(200, {
            "symbol": symbol,
            "period": query.get("period") or "1d",
            "adjust": query.get("adjust") or "none",
            "rows": rows,
        })


def main() -> None:
    parser = argparse.ArgumentParser(description="AKShare bridge for KLineStudio")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"AKShare bridge ready on http://{args.host}:{args.port}")
    print("Keep this window open; Ctrl+C stops the bridge.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nbye")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
