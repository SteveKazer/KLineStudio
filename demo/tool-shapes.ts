/*
 * Shape thumbnails for the tool flyout.
 *
 * The menu used to print "2 次点击" on the right of every row — text that says
 * nothing about what the tool *draws*, which is the only thing the user is
 * looking for when they scan the list. Every row now carries a 44 x 24 diagram
 * of its own geometry instead, drawn in the same quiet stroke as the toolbar
 * icons (currentColor, so it follows the theme).
 *
 * The drawings follow the library's own renderers: a ray starts at its first
 * point and only runs right, an extended line runs both ways, a pitchfork
 * shares one origin between three lines, a fib retracement only has horizontal
 * levels, and so on. Where two tools share geometry (the Elliott waves, the
 * patterns) they share a glyph, because a menu is read in one glance and
 * inventing differences would say less than repeating an honest one.
 */

const STROKE = 'stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"';

const wrap = (body: string): string =>
  `<svg class="tool-shape" viewBox="0 0 44 24" width="44" height="24" fill="none" ${STROKE} aria-hidden="true">${body}</svg>`;

/** Path through the given points. */
const poly = (points: Array<[number, number]>, extra = ""): string =>
  `<path d="M${points.map(([x, y]) => `${x} ${y}`).join("L")}" ${extra}/>`;

const seg = (x1: number, y1: number, x2: number, y2: number, extra = ""): string =>
  `<path d="M${x1} ${y1}L${x2} ${y2}" ${extra}/>`;

/** Filled handle, like the ones the real drawing shows at its anchors. */
const dot = (x: number, y: number, r = 1.6): string =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;

const ring = (x: number, y: number, r = 1.7): string => `<circle cx="${x}" cy="${y}" r="${r}"/>`;

const DASH = 'stroke-dasharray="2.6 2.2"';
const FAINT = 'opacity=".55"';

/** Horizontal level with a stub label on the right, the way fibonacci levels look. */
const level = (y: number, x1 = 5, x2 = 32, extra = ""): string =>
  `${seg(x1, y, x2, y, extra)}<path d="M34 ${y - 2.4}h6v4.8h-6z" stroke-width=".9" ${FAINT}/>`;

/** A three-line fork: median plus two prongs from one origin. */
const fork = (origin: [number, number], ends: Array<[number, number]>, extra = ""): string =>
  ends.map(([x, y], i) => seg(origin[0], origin[1], x, y, i === 1 ? extra : "")).join("");

const zigzag = (points: Array<[number, number]>, extra = ""): string =>
  poly(points, extra) + points.map(([x, y]) => dot(x, y, 1.4)).join("");

export const TOOL_SHAPES: Record<string, string> = {
  /* ── Lines ──────────────────────────────────────────────────────────────── */
  "trend-line": wrap(seg(8, 18, 36, 7) + ring(8, 18) + ring(36, 7)),
  ray: wrap(seg(8, 18, 40, 7) + dot(8, 18) + ring(21, 12.9)),
  "info-line":
    wrap(seg(8, 18, 36, 7) + ring(8, 18) + ring(36, 7) + `<path d="M17 9.4h11v4.6H17z" stroke-width=".9" ${FAINT}/>`),
  "extended-line": wrap(seg(3, 20.5, 41, 4.5) + ring(15, 15.2) + ring(29, 8.8)),
  "trend-angle":
    wrap(seg(7, 18, 36, 7) + dot(7, 18) + `<path d="M16.5 18a9.5 9.5 0 0 0 .9-3.6"/>` + `<path d="M14 13.6h5" stroke-width=".9" ${FAINT}/>`),
  "horizontal-line": wrap(seg(4, 12, 32, 12) + `<path d="M34 9.6h6v4.8h-6z" stroke-width=".9" ${FAINT}/>` + dot(20, 12)),
  "horizontal-ray": wrap(seg(9, 12, 40, 12) + dot(9, 12) + `<path d="M4 9.6h4v4.8H4z" stroke-width=".9" ${FAINT}/>`),
  "vertical-line": wrap(seg(22, 3, 22, 21) + dot(22, 12)),
  "cross-line": wrap(seg(22, 3, 22, 21) + seg(4, 12, 40, 12) + ring(22, 12, 2.4)),

  /* ── Channels ───────────────────────────────────────────────────────────── */
  "parallel-channel": wrap(seg(7, 16, 34, 5) + seg(7, 21, 34, 10) + seg(7, 18.5, 34, 7.5, DASH)),
  "multi-channel": wrap(
    [4, 8, 12, 16, 20].map((y) => seg(7, y, 33, y - 4.4)).join(""),
  ),
  "regression-trend": wrap(
    zigzag([[7, 18], [13, 11], [19, 15], [25, 7], [31, 11]], 'stroke-width=".9" opacity=".5"') +
      seg(6, 19, 34, 6) + seg(6, 21.5, 34, 8.5, DASH) + seg(6, 16.5, 34, 3.5, DASH),
  ),
  "flat-top-bottom": wrap(seg(7, 17, 25, 6) + seg(25, 6, 38, 6) + seg(7, 21, 38, 21, FAINT)),
  "disjoint-channel": wrap(seg(6, 15, 20, 8) + seg(6, 19, 20, 12) + seg(24, 17, 38, 10) + seg(24, 21, 38, 14)),

  /* ── Pitchforks ─────────────────────────────────────────────────────────── */
  pitchfork: wrap(fork([8, 20], [[38, 4], [38, 12], [38, 20]], "stroke-dasharray=\"3 2\"")),
  "schiff-pitchfork": wrap(seg(8, 20, 16, 16) + fork([16, 16], [[38, 5], [38, 13], [38, 21]], DASH)),
  "modified-schiff-pitchfork": wrap(fork([8, 14], [[38, 5], [38, 13], [38, 21]], DASH)),
  "inside-pitchfork": wrap(seg(8, 20, 22, 8) + seg(8, 20, 36, 4) + seg(8, 20, 36, 20, DASH)),

  /* ── Fibonacci ──────────────────────────────────────────────────────────── */
  "fib-retracement": wrap(level(6) + level(11) + level(15.5, 5, 30, FAINT) + level(20, 5, 28)),
  "trend-based-fib-extension": wrap(zigzag([[6, 19], [18, 8], [28, 15]]) + level(6, 28, 38) + level(12, 28, 38, FAINT)),
  "fib-channel": wrap(seg(6, 18, 34, 5) + seg(6, 22, 34, 9) + level(11, 6, 34, DASH) + level(15.5, 6, 34, FAINT)),
  "fib-time-zone": wrap(seg(8, 4, 8, 21) + seg(17, 4, 17, 21) + seg(30, 4, 30, 21) + seg(4, 21, 40, 21)),
  "fib-speed-resistance-fan": wrap(seg(8, 20, 38, 20) + seg(8, 20, 37, 13) + seg(8, 20, 32, 5)),
  "trend-based-fib-time": wrap(zigzag([[6, 18], [15, 8], [24, 15]]) + seg(30, 4, 30, 21, FAINT) + seg(36, 4, 36, 21, FAINT)),
  "fib-circles": wrap(`<circle cx="20" cy="12" r="3.4"/><circle cx="20" cy="12" r="6.6" ${FAINT}/><circle cx="20" cy="12" r="9.6" ${FAINT}/>` + dot(20, 12, 1.3)),
  "fib-spiral": wrap(`<path d="M14 19a6 6 0 0 1 10-5"/><path d="M9 20a11 11 0 0 1 18-6.5" ${FAINT}/><path d="M5 21a17 17 0 0 1 26-8" ${FAINT}/>`),
  "fib-speed-resistance-arcs": wrap(`<path d="M18 20a9 9 0 0 1 9-9"/><path d="M11 20a16 16 0 0 1 16-16" ${FAINT}/>` + seg(4, 20, 38, 20, FAINT)),
  "fib-wedge": wrap(seg(7, 19, 36, 5) + seg(7, 19, 36, 19) + seg(7, 19, 30, 9, FAINT) + seg(7, 19, 33, 14, FAINT)),
  pitchfan: wrap(seg(7, 20, 38, 20) + seg(7, 20, 36, 12) + seg(7, 20, 30, 5) + poly([[7, 20], [20, 10], [28, 16]], DASH)),

  /* ── Gann ───────────────────────────────────────────────────────────────── */
  "gann-box": wrap(`<path d="M7 4h30v16H7z"/>` + seg(7, 12, 37, 12, FAINT) + seg(22, 4, 22, 20, FAINT) + seg(7, 20, 37, 4, DASH)),
  "gann-square-fixed": wrap(`<path d="M9 3h26v18H9z"/>` + seg(9, 21, 35, 3) + seg(9, 3, 35, 21)),
  "gann-square": wrap(`<path d="M9 3h26v18H9z"/>` + seg(9, 12, 35, 12, FAINT) + seg(17.5, 3, 17.5, 21, FAINT) + seg(26.5, 3, 26.5, 21, FAINT)),
  "gann-fan": wrap(seg(8, 20, 38, 20) + seg(8, 20, 37, 15) + seg(8, 20, 33, 9) + seg(8, 20, 25, 4) + seg(8, 20, 14, 4, FAINT)),

  /* ── Chart patterns ─────────────────────────────────────────────────────── */
  "xabcd-pattern": wrap(zigzag([[5, 18], [13, 7], [20, 15], [28, 5], [38, 13]])),
  "cypher-pattern": wrap(zigzag([[5, 19], [12, 8], [20, 14], [27, 6], [36, 16]])),
  "head-and-shoulders": wrap(zigzag([[4, 17], [10, 11], [16, 18], [23, 5], [30, 18], [35, 12], [41, 16]])),
  "abcd-pattern": wrap(zigzag([[6, 19], [16, 7], [25, 15], [38, 5]])),
  "triangle-pattern": wrap(zigzag([[5, 5], [33, 11], [8, 19], [30, 11.6]], 'stroke-width="1"') + seg(5, 5, 38, 12, FAINT)),
  "three-drives-pattern": wrap(zigzag([[5, 18], [11, 9], [16, 15], [24, 5], [30, 12], [38, 4]], "")),

  /* ── Elliott waves ──────────────────────────────────────────────────────── */
  "elliott-impulse": wrap(zigzag([[4, 18], [10, 8], [16, 14], [24, 5], [30, 11], [39, 4]])),
  "elliott-correction": wrap(zigzag([[8, 6], [17, 17], [27, 8], [37, 17]])),
  "elliott-triangle": wrap(zigzag([[5, 6], [14, 18], [22, 7], [31, 17], [39, 10]])),
  "elliott-double-combo": wrap(zigzag([[4, 8], [11, 17], [18, 7], [25, 16], [32, 6], [39, 14]])),
  "elliott-triple-combo": wrap(zigzag([[3, 7], [9, 17], [15, 8], [22, 18], [29, 6], [35, 15], [41, 9]])),

  /* ── Cycles ─────────────────────────────────────────────────────────────── */
  "cyclic-lines": wrap(seg(8, 5, 8, 20) + seg(22, 5, 22, 20) + seg(36, 5, 36, 20) + seg(8, 3, 36, 3) + seg(4, 20, 40, 20, FAINT)),
  "time-cycles": wrap(`<circle cx="22" cy="8" r="4.6"/>` + seg(22, 3.4, 22, 21, FAINT) + seg(13, 18, 31, 18, FAINT)),
  "sine-line": wrap(`<path d="M3 12c4-8 8-8 12 0s8 8 12 0 8-8 12 0"/>`),

  /* ── Forecasting ────────────────────────────────────────────────────────── */
  "long-position":
    wrap(`<path d="M8 13h26v8H8z" ${FAINT}/>` + seg(8, 13, 8, 21) + `<path d="M21 17V6M17.6 9.4 21 6l3.4 3.4"/>` + dot(21, 17, 1.3)),
  "short-position":
    wrap(`<path d="M8 5h26v7H8z" ${FAINT}/>` + seg(8, 12, 8, 4) + `<path d="M21 18V7M17.6 14.6 21 18l3.4-3.4"/>` + dot(21, 7, 1.3)),
  "position-forecast": wrap(`<path d="M7 6h30v6H7z"/>` + `<path d="M7 12h30v7H7z" opacity=".5"/>` + seg(22, 6, 22, 19, FAINT)),
  "bar-pattern": wrap(`<path d="M7 10v8h5v-8z"/><path d="M15 6v12h5V6z"/><path d="M23 11v7h5v-7z"/><path d="M31 8v10h6V8z"/>`),
  "ghost-feed": wrap(zigzag([[5, 18], [12, 9], [19, 15]]) + poly([[19, 15], [27, 6], [34, 13], [41, 5]], DASH)),
  sector: wrap(`<path d="M12 12 12 4a8 8 0 0 1 8 8z" /><path d="M12 12 20 4a8 8 0 0 1 4 14z" ${FAINT}/>` + seg(12, 12, 33, 14, FAINT)),
  "anchored-vwap": wrap(`<path d="M6 19c6-2 9-11 16-12s10 4 15 4"/>` + dot(6, 19, 1.8)),
  "fixed-range-volume-profile": wrap(`<path d="M8 5h14v14H8z"/>` + `<path d="M24 8h14M24 11h9M24 14h11M24 17h6" stroke-width="2.2" opacity=".6"/>`),
  "anchored-volume-profile": wrap(`<path d="M8 5h14v14H8z" ${FAINT}/>` + `<path d="M24 6h12M24 10h7M24 14h13M24 18h5" stroke-width="2.2" opacity=".6"/>` + dot(30, 21, 1.6)),
  "price-range": wrap(seg(7, 5, 37, 5) + seg(7, 19, 37, 19) + `<path d="M22 6v12M19.4 9 22 6l2.6 3M19.4 15 22 18l2.6-3"/>`),
  "date-range": wrap(seg(9, 5, 9, 20) + seg(35, 5, 35, 20) + `<path d="M10 12.5h24M13 9.9l-3 2.6 3 2.6M31 9.9l3 2.6-3 2.6"/>`),
  "date-and-price-range": wrap(`<path d="M8 6h28v13H8z" ${FAINT}/>` + `<path d="M22 7v11M19.6 9.6 22 7.2l2.4 2.4M19.6 15.4 22 17.8l2.4-2.4"/>` + `<path d="M9 19.5h26M11.4 17.4 9 19.5l2.4 2.1M32.6 17.4 35 19.5l-2.4 2.1" opacity=".6"/>`),

  /* ── Brushes, arrows, shapes ────────────────────────────────────────────── */
  brush: wrap(`<path d="M5 16c3-6 5 3 8-2s5 3 8-2 4 2 7-1 4 1 6-2"/>`),
  highlighter: wrap(`<path d="M5 15.5c4-3 7 3 11 .6s6 2 10-.6 6 1 9-.8" stroke-width="3.4" opacity=".55"/>`),
  "arrow-marker": wrap(dot(14, 12, 1.8) + `<path d="M20 12h18M33 7.4 38 12l-5 4.6"/>`),
  arrow: wrap(seg(8, 18, 34, 7) + `<path d="M34 7 27 6.4M34 7l-1.4 6.6"/>` + dot(8, 18, 1.4)),
  "arrow-mark-up": wrap(`<path d="M22 20V6M15 13l7-7 7 7" stroke-width="1.6"/>`),
  "arrow-mark-down": wrap(`<path d="M22 4v14M15 11l7 7 7-7" stroke-width="1.6"/>`),
  rectangle: wrap(`<path d="M7 5h30v14H7z"/>`),
  "rotated-rectangle": wrap(`<path d="M9 16 16 5l23 5-7 11z"/>`),
  path: wrap(zigzag([[7, 17], [15, 8], [23, 15], [31, 6]], "")),
  circle: wrap(`<circle cx="22" cy="12" r="8.4"/>` + dot(22, 12, 1.4)),
  ellipse: wrap(`<ellipse cx="22" cy="12" rx="15" ry="6.6"/>` + dot(22, 12, 1.4)),
  polyline: wrap(`<path d="M6 18 15 7l8 8 6-5 5 4"/>`),
  triangle: wrap(`<path d="M22 4 38 20H6z"/>`),
  arc: wrap(`<path d="M6 19a16 16 0 0 1 32 0"/>` + dot(6, 19, 1.4) + dot(38, 19, 1.4)),
  curve: wrap(`<path d="M6 19C14 3 30 3 38 19"/>` + dot(6, 19, 1.4) + dot(38, 19, 1.4)),
  "double-curve": wrap(`<path d="M6 18c6-14 10 14 16 0s10-14 16 0"/>` + dot(6, 18, 1.4) + dot(22, 12, 1.2) + dot(38, 18, 1.4)),

  /* ── Annotation ─────────────────────────────────────────────────────────── */
  text: wrap(`<path d="M13 6h18M22 6v13M17 19h10" stroke-width="1.3"/>`),
  note: wrap(`<path d="M10 5h24v14H10z"/><path d="M34 5v5h-5" ${FAINT}/>`),
  "price-note": wrap(`<path d="M12 5h22v10H12z"/><path d="M4 12h8"/>` + seg(12, 10, 34, 10, FAINT)),
  pin: wrap(`<path d="M22 21s7-7.6 7-12a7 7 0 1 0-14 0c0 4.4 7 12 7 12z"/><circle cx="22" cy="9" r="2.6"/>`),
  table: wrap(`<path d="M7 5h30v14H7z"/><path d="M7 10h30M7 14.5h30M18 5v14M28 5v14" ${FAINT}/>`),
  callout: wrap(`<path d="M6 5h32v10H6z"/><path d="M13 15l-1 5 6-5"/>`),
  comment: wrap(`<path d="M6 5h32v11H20l-6 5v-5H6z"/>`),
  "price-label": wrap(`<path d="M6 12h18"/><path d="M24 7h14v10H24z" />`),
  signpost: wrap(`<path d="M22 3v18"/><path d="M8 6h20l4 3-4 3H8z"/>`),
  "flag-mark": wrap(`<path d="M12 3v18"/><path d="M12 5h20l-4 4 4 4H12z"/>`),
};

/** Fallback: a plain line between two anchors, for any kind not listed. */
const GENERIC = wrap(seg(8, 18, 36, 7) + ring(8, 18) + ring(36, 7));

export function toolShape(kind: string): string {
  return TOOL_SHAPES[kind] ?? GENERIC;
}
