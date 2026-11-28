/**
 * A host that shows its toolbar only on a deliberate click can narrow the
 * mouse hit slop. Touch / pen keep their own (wider) tolerance.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ptr, setup } from "./pointer-harness";

afterEach(() => vi.unstubAllGlobals());

function line(s: ReturnType<typeof setup>): void {
  s.dm.setTool("trend-line");
  s.el.dispatchEvent(ptr("pointerdown", "mouse", 50, 50));
  s.win.dispatchEvent(ptr("pointerup", "mouse", 50, 50));
  s.el.dispatchEvent(ptr("pointerdown", "mouse", 150, 150));
  s.win.dispatchEvent(ptr("pointerup", "mouse", 150, 150));
  s.dm.setTool(null);
}

describe("mouseHitTolerance", () => {
  it("still selects on an exact click", () => {
    const s = setup({ selectAfterPlacement: false, mouseHitTolerance: 2 });
    line(s);
    s.el.dispatchEvent(ptr("pointerdown", "mouse", 100, 100));
    s.win.dispatchEvent(ptr("pointerup", "mouse", 100, 100));
    expect(s.dm.selection()).toHaveLength(1);
  });

  it("does not select on a near miss that the default slop would accept", () => {
    const s = setup({ selectAfterPlacement: false, mouseHitTolerance: 2 });
    line(s);
    // 3.5 px from the stroke: inside the default 6 px slop, outside 2 px.
    s.el.dispatchEvent(ptr("pointerdown", "mouse", 103, 97));
    s.win.dispatchEvent(ptr("pointerup", "mouse", 103, 97));
    expect(s.dm.selection()).toEqual([]);
  });

  it("keeps the default behaviour when the option is absent", () => {
    const s = setup({ selectAfterPlacement: false });
    line(s);
    s.el.dispatchEvent(ptr("pointerdown", "mouse", 103, 97));
    s.win.dispatchEvent(ptr("pointerup", "mouse", 103, 97));
    expect(s.dm.selection()).toHaveLength(1);
  });
});
