/** Chart indicators with editable parameters. Separates calculation from drawing. */
import { HistogramSeries, LineSeries, type IChartApi, type ISeriesApi, type SeriesType } from "lightweight-charts";
import type { Candle } from "./data";

export type IndicatorConfig = {
  ma: { enabled: boolean; period: number };
  volume: { enabled: boolean };
  macd: { enabled: boolean; fast: number; slow: number; signal: number };
  kdj: { enabled: boolean; period: number };
  rsi: { enabled: boolean; period: number };
};

export function defaultIndicators(): IndicatorConfig {
  return {
    ma: { enabled: true, period: 5 },
    volume: { enabled: true },
    macd: { enabled: true, fast: 12, slow: 26, signal: 9 },
    kdj: { enabled: false, period: 9 },
    rsi: { enabled: false, period: 14 },
  };
}

export function normalizeIndicators(value: unknown): IndicatorConfig {
  const d = defaultIndicators();
  const raw = (value ?? {}) as Partial<IndicatorConfig>;
  const num = (v: unknown, fallback: number, min: number, max: number) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  return {
    ma: { enabled: raw.ma?.enabled ?? d.ma.enabled, period: num(raw.ma?.period, d.ma.period, 2, 250) },
    volume: { enabled: raw.volume?.enabled ?? d.volume.enabled },
    macd: {
      enabled: raw.macd?.enabled ?? d.macd.enabled,
      fast: num(raw.macd?.fast, d.macd.fast, 2, 200),
      slow: num(raw.macd?.slow, d.macd.slow, 3, 400),
      signal: num(raw.macd?.signal, d.macd.signal, 2, 100),
    },
    kdj: { enabled: raw.kdj?.enabled ?? d.kdj.enabled, period: num(raw.kdj?.period, d.kdj.period, 2, 100) },
    rsi: { enabled: raw.rsi?.enabled ?? d.rsi.enabled, period: num(raw.rsi?.period, d.rsi.period, 2, 200) },
  };
}

function sma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

function ema(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0] ?? 0;
  for (const value of values) { prev = value * k + prev * (1 - k); out.push(prev); }
  return out;
}

function rsi(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = [];
  if (values.length <= period) return values.map(() => null);
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    gain += Math.max(0, diff);
    loss += Math.max(0, -diff);
  }
  gain /= period; loss /= period;
  const calc = () => (loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  for (let i = 0; i < values.length; i++) {
    if (i < period) { out.push(null); continue; }
    if (i > period) {
      const diff = values[i] - values[i - 1];
      gain = (gain * (period - 1) + Math.max(0, diff)) / period;
      loss = (loss * (period - 1) + Math.max(0, -diff)) / period;
    }
    out.push(calc());
  }
  return out;
}

function kdj(candles: Candle[], period: number): { k: number[]; d: number[]; j: number[] } {
  const k: number[] = [];
  const d: number[] = [];
  const j: number[] = [];
  let prevK = 50;
  let prevD = 50;
  for (let i = 0; i < candles.length; i++) {
    const slice = candles.slice(Math.max(0, i - period + 1), i + 1);
    const high = Math.max(...slice.map((c) => Number(c.high)));
    const low = Math.min(...slice.map((c) => Number(c.low)));
    const rsv = high === low ? 50 : ((Number(candles[i].close) - low) / (high - low)) * 100;
    prevK = (2 * prevK + rsv) / 3;
    prevD = (2 * prevD + prevK) / 3;
    k.push(prevK); d.push(prevD); j.push(3 * prevK - 2 * prevD);
  }
  return { k, d, j };
}

function syntheticVolume(candles: Candle[]): number[] {
  return candles.map((c) => {
    const range = Math.abs(Number(c.close) - Number(c.open)) / Math.max(Number(c.open), 0.0001);
    return Math.round(500000 + range * 8000000 + (Number(c.time) % 997) * 1200);
  });
}

export class IndicatorLayer {
  private series: Array<ISeriesApi<SeriesType>> = [];

  constructor(private readonly chart: IChartApi) {}

  update(candles: Candle[], config: IndicatorConfig): void {
    this.clear();
    if (!config.volume.enabled && !config.macd.enabled && !config.kdj.enabled && !config.rsi.enabled) {
      this.chart.priceScale("right").applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 } });
    }
    if (!candles.length) return;
    const closes = candles.map((c) => Number(c.close));
    const times = candles.map((c) => c.time);
    const line = (values: Array<number | null>, color: string, scaleId?: string) => {
      const data = values.flatMap((v, i) => v == null || !Number.isFinite(v) ? [] : [{ time: times[i], value: v }]);
      if (!data.length) return;
      const s = this.chart.addSeries(LineSeries, {
        color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        ...(scaleId ? { priceScaleId: scaleId } : {}),
      });
      s.setData(data);
      this.series.push(s);
    };

    const subScales: string[] = [];
    const slot = (id: string) => { subScales.push(id); return id; };
    // A price scale only exists once a series with that id has been added.
    // Each sub-indicator gets an equal slice at the bottom; the main K-line
    // scale must stop above them, otherwise candles and sub-charts overlap.
    const setMargins = (id: string) => {
      const i = subScales.indexOf(id);
      const n = subScales.length;
      const bottom = 0.03 + i * 0.14;
      const top = 1 - 0.03 - (i + 1) * 0.14;
      this.chart.priceScale(id).applyOptions({ scaleMargins: { top, bottom } });
      this.chart.priceScale("right").applyOptions({ scaleMargins: { top: 0.08, bottom: Math.min(0.75, 0.03 + n * 0.14) } });
    };

    if (config.ma.enabled) {
      for (const [mult, color] of [[1, "#f5a623"], [2, "#2962ff"], [4, "#b07cff"]] as const) {
        const p = Math.max(2, config.ma.period * mult);
        line(sma(closes, p), color);
      }
    }

    if (config.volume.enabled) {
      const scaleId = slot("ind-vol");
      const volumes = syntheticVolume(candles);
      const s = this.chart.addSeries(HistogramSeries, {
        priceScaleId: scaleId, priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false,
      });
      setMargins(scaleId);
      s.setData(candles.map((c, i) => ({
        time: c.time,
        value: volumes[i],
        color: Number(c.close) >= Number(c.open) ? "rgba(242,54,69,0.65)" : "rgba(8,153,129,0.65)",
      })));
      this.series.push(s);
    }

    if (config.macd.enabled) {
      const scaleId = slot("ind-macd");
      const fast = ema(closes, config.macd.fast);
      const slow = ema(closes, config.macd.slow);
      const dif = fast.map((v, i) => v - slow[i]);
      const dea = ema(dif, config.macd.signal);
      const s = this.chart.addSeries(HistogramSeries, {
        priceScaleId: scaleId, priceLineVisible: false, lastValueVisible: false,
      });
      setMargins(scaleId);
      s.setData(dif.map((v, i) => ({
        time: times[i], value: (v - dea[i]) * 2,
        color: v - dea[i] >= 0 ? "rgba(242,54,69,0.75)" : "rgba(8,153,129,0.75)",
      })));
      this.series.push(s);
      line(dif, "#f5a623", scaleId);
      line(dea, "#2962ff", scaleId);
    }

    if (config.kdj.enabled) {
      const scaleId = slot("ind-kdj");
      const { k, d, j } = kdj(candles, config.kdj.period);
      line(k, "#f5a623", scaleId);
      line(d, "#2962ff", scaleId);
      line(j, "#b07cff", scaleId);
      setMargins(scaleId);
    }

    if (config.rsi.enabled) {
      const scaleId = slot("ind-rsi");
      line(rsi(closes, config.rsi.period), "#b07cff", scaleId);
      line(closes.map(() => 70), "rgba(140,140,140,0.5)", scaleId);
      line(closes.map(() => 30), "rgba(140,140,140,0.5)", scaleId);
      setMargins(scaleId);
    }

  }

  clear(): void {
    for (const s of this.series) this.chart.removeSeries(s);
    this.series = [];
  }

  destroy(): void {
    this.clear();
  }
}
