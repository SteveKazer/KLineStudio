// Fork feature: multi-channel — N equal-width channels (N+1 parallel lines).
// Verifies the tool is registered, the scene emits N+1 lines at even spacing,
// the anchors match the parallel channel's 6 handles, and hit tests see every line.
import { describe, expect, it } from "vitest";
import type { Time } from "lightweight-charts";
import {
  OVERLAY_SPECS,
  buildNewDrawing,
  defaultStyleFor,
  hitTestKind,
  sceneOf,
  type Drawing,
  type Pt,
} from "../src";

const W = 800;
const H = 500;
const pts: Pt[] = [{ x: 100, y: 300 }, { x: 500, y: 300 }, { x: 100, y: 400 }];
const data = (): [DataPoint, DataPoint, DataPoint] => [
  { time: 1 as Time, price: 300 },
  { time: 2 as Time, price: 300 },
  { time: 1 as Time, price: 200 },
];
type DataPoint = { time: Time; price: number };

function drawing(n: number): Drawing {
  return {
    id: "mc",
    kind: "multi-channel",
    points: data(),
    style: { ...defaultStyleFor("multi-channel"), channelCount: n },
  } as unknown as Drawing;
}

function lines(n: number) {
  const scene = sceneOf(drawing(n), pts, { w: W, h: H, coords: null, selected: false });
  return scene.filter((i) => i.t === "line");
}

describe("multi-channel (fork feature)", () => {
  it("is a registered 3-click tool with a default channel count of 2", () => {
    const spec = OVERLAY_SPECS["multi-channel"];
    expect(spec.pointCount).toBe(3);
    expect(defaultStyleFor("multi-channel").channelCount).toBe(2);
  });

  it("placement re-anchors the 3rd point like the parallel channel", () => {
    const p: DataPoint[] = [
      { time: 10 as Time, price: 100 },
      { time: 20 as Time, price: 120 },
      { time: 18 as Time, price: 150 },
    ];
    const nd = buildNewDrawing("multi-channel", p)!;
    expect(nd.kind).toBe("multi-channel");
    // offset re-anchored to p0's time, preserving the vertical offset
    expect(Number(nd.points[2]!.time)).toBe(10);
  });

  it("draws exactly N+1 lines, evenly spaced between the two edges", () => {
    for (const n of [1, 2, 3, 5]) {
      const ls = lines(n);
      expect(ls.length).toBe(n + 1);
      // lines run from a.x=100 with y = a.y + (i/n)*dy, dy = 100
      const ys = ls.map((l) => l.a.y).sort((x, y) => x - y);
      for (let i = 0; i < ys.length; i++) expect(ys[i]).toBeCloseTo(300 + (i / n) * 100, 5);
    }
  });

  it("shows 6 drag anchors when selected (same handles as parallel channel)", () => {
    const scene = sceneOf(drawing(2), pts, { w: W, h: H, coords: null, selected: true });
    const anchors = scene.find((i) => i.t === "anchors");
    expect(anchors && anchors.t === "anchors" ? anchors.pts.length : 0).toBe(6);
  });

  it("hits all N+1 lines and the band between them", () => {
    const dr = drawing(2);
    expect(hitTestKind(dr, pts, { x: 250, y: 300 }, W, H, null)).toEqual({ hit: "body" }); // edge 0
    expect(hitTestKind(dr, pts, { x: 250, y: 350 }, W, H, null)).toEqual({ hit: "body" }); // middle
    expect(hitTestKind(dr, pts, { x: 250, y: 400 }, W, H, null)).toEqual({ hit: "body" }); // edge 1
    expect(hitTestKind(dr, pts, { x: 250, y: 375 }, W, H, null)).toEqual({ hit: "body", background: true }); // inside band
  });
});
