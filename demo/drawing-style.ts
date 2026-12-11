/** Drawing style editing shared by the selection bar and the right-click menu. */
import type { Drawing, DrawingKind, DrawingStyle } from "../src";
import type { LineStyle } from "../src/core/types";
import type { DrawingManager } from "../src";

/** Tools that render one or more parallel bands. Their per-level colour/width
 * overrides the drawing style, so style edits must also update `levels`. */
export const CHANNEL_KINDS = new Set<string>([
  "parallel-channel",
  "multi-channel",
  "disjoint-channel",
  "fib-channel",
]);

export function isChannelKind(kind: string): boolean {
  return CHANNEL_KINDS.has(kind);
}

export type StylePatch = {
  color?: string;
  width?: number;
  lineStyle?: LineStyle;
  fillBackground?: boolean;
  backgroundColor?: string;
  transparency?: number;
  channelCount?: number;
};

export type EffectiveStyle = {
  color: string;
  width: number;
  lineStyle: LineStyle;
  fillBackground: boolean;
  backgroundColor: string;
  transparency: number;
  channelCount: number;
};

export function effectiveStyle(d: Drawing): EffectiveStyle {
  const s = d.style as DrawingStyle;
  return {
    color: s.color ?? "#2962ff",
    width: s.width ?? 1,
    lineStyle: s.lineStyle ?? "solid",
    fillBackground: s.fillBackground !== false,
    backgroundColor: s.backgroundColor ?? s.color ?? "#2962ff",
    transparency: s.transparency ?? 80,
    channelCount: s.channelCount ?? 2,
  };
}

/** Apply a style patch to selected drawings in place. Level-based tools
 * (channels, fib, pitchfork, ...) paint each line with its own `LevelDef`,
 * which shadows the top-level colour/width/style — sync those too, otherwise
 * the user's edit would appear to do nothing.
 *
 * Changing the line colour also recolours the channel fill unless the same
 * patch explicitly sets a fill colour: the fill defaults to the stroke, so
 * switching 线颜色 must carry the band along instead of leaving a stale fill. */
export function applyStyleToDrawings(dm: DrawingManager, ids: readonly string[], patch: StylePatch): number {
  let changed = 0;
  for (const id of ids) {
    const d = dm.get(id);
    if (!d || d.locked) continue;
    const style: DrawingStyle = { ...d.style, ...patch } as DrawingStyle;
    if (patch.color !== undefined && patch.backgroundColor === undefined) {
      style.backgroundColor = patch.color;
    }
    if (style.levels) {
      // Hidden levels keep their factory colour so re-enabling them does not
      // silently lose the tool's per-level meaning.
      style.levels = style.levels.map((l) => l.visible === false ? l : ({
        ...l,
        ...(patch.color !== undefined ? { color: patch.color } : {}),
        ...(patch.width !== undefined ? { width: patch.width } : {}),
        ...(patch.lineStyle !== undefined ? { style: patch.lineStyle } : {}),
      }));
    }
    dm.update({ ...d, style } as Drawing);
    changed++;
  }
  return changed;
}

export function kindOf(d: Drawing): DrawingKind {
  return d.kind;
}
