/**
 * Localise the labels drawn on the chart by the drawing library.
 *
 * The core calls the host's `formatLabel` hook for every drawing label, so the
 * workbench maps fixed captions and stats wording here instead of changing the
 * library's English defaults. Numbers, prices and dates stay as the library
 * formats them.
 */
import type { DrawingLabel, LabelFormatter } from "../src";
import type { Lang } from "./i18n";

const CAPTION_ZH: Record<string, string> = {
  "Left Shoulder": "左肩",
  Head: "头部",
  "Right Shoulder": "右肩",
  SUCCESS: "成功",
  FAILURE: "失败",
  "Add text": "添加文本",
  Text: "文本",
  Note: "备注",
  Comment: "评论",
  "Price note": "价格备注",
  Signpost: "路标",
  Callout: "标注框",
};

function grouped(n: number): string {
  return n.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

function volumeText(v: number): string {
  const abs = Math.abs(v);
  const rounded = (n: number) => grouped(Math.round(n * 100) / 100);
  if (abs >= 1e9) return `${rounded(v / 1e9)} 十亿`;
  if (abs >= 1e6) return `${rounded(v / 1e6)} 百万`;
  if (abs >= 1e3) return `${rounded(v / 1e3)} 千`;
  return grouped(v);
}

function spanText(seconds: number): string {
  const neg = seconds < 0;
  let t = Math.abs(Math.round(seconds));
  const d = Math.floor(t / 86400); t -= d * 86400;
  const h = Math.floor(t / 3600); t -= h * 3600;
  const m = Math.floor(t / 60); t -= m * 60;
  const parts: string[] = [];
  if (d) parts.push(`${d}天`);
  if (h) parts.push(`${h}小时`);
  if (m) parts.push(`${m}分`);
  if (t || !parts.length) parts.push(`${t}秒`);
  return `${neg ? "-" : ""}${parts.join(" ")}`;
}

/** Replace the remaining English words in a composed stats row. */
function translateWords(text: string): string {
  return text
    .replace(/Closed PnL:/g, "已平盈亏：")
    .replace(/Open PnL:/g, "持仓盈亏：")
    .replace(/Risk\/reward ratio:/g, "盈亏比：")
    .replace(/Target:/g, "目标：")
    .replace(/Stop:/g, "止损：")
    .replace(/Amount:/g, "数量：")
    .replace(/PnL:/g, "盈亏：")
    .replace(/Qty:/g, "数量：")
    .replace(/distance:/g, "距离：")
    .replace(/\bVol\b/g, "量")
    .replace(/(\d[\d,.]*)\s*bars\b/g, "$1 根K线")
    .replace(/(\d[\d,.]*)\s*px\b/g, "$1 像素");
}

export function makeLabelFormatter(lang: Lang): LabelFormatter | undefined {
  if (lang !== "zh") return undefined;
  return (label: DrawingLabel): string => {
    const defaultText = label.text;
    switch (label.id) {
      case "caption":
        return CAPTION_ZH[defaultText] ?? defaultText;
      case "bars-range":
        return `${grouped(label.bars)} 根K线`;
      case "distance":
        return `距离：${grouped(label.distancePx)} 像素`;
      case "volume":
        return `量 ${volumeText(label.volume)}`;
      case "time-span":
        return spanText(label.seconds);
      case "price-range":
      case "position-target":
      case "position-stop":
      case "position-middle":
      case "stats-row":
        return translateWords(defaultText);
      default:
        return defaultText;
    }
  };
}
