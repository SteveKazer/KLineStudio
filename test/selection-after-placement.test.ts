/**
 * Hosts that show a selection toolbar only on an explicit click can opt out
 * of the TV "select every new drawing" behaviour. The drawing itself is still
 * created and can be selected later by clicking it with no tool armed.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ptr, setup } from "./pointer-harness";

afterEach(() => vi.unstubAllGlobals());

function placeTrendLine(s: ReturnType<typeof setup>): number {
  s.dm.setTool("trend-line");
  s.el.dispatchEvent(ptr("pointerdown", "mouse", 50, 50));
  s.win.dispatchEvent(ptr("pointerup", "mouse", 50, 50));
  s.el.dispatchEvent(ptr("pointerdown", "mouse", 150, 150));
  s.win.dispatchEvent(ptr("pointerup", "mouse", 150, 150));
  return s.dm.drawings().length;
}

describe("selectAfterPlacement", () => {
  it("keeps TV behaviour by default", () => {
    const s = setup();
    expect(placeTrendLine(s)).toBe(1);
    expect(s.dm.selection()).toHaveLength(1);
  });

  it("leaves the new drawing unselected when disabled", () => {
    const s = setup({ selectAfterPlacement: false });
    expect(placeTrendLine(s)).toBe(1);
    expect(s.dm.selection()).toEqual([]);
    expect(s.dm.drawings()).toHaveLength(1);
  });

  it("still selects on an explicit click after placement", () => {
    const s = setup({ selectAfterPlacement: false });
    placeTrendLine(s);
    s.dm.setTool(null);
    // The trend line runs from (50,50) to (150,150); click on its body.
    s.el.dispatchEvent(ptr("pointerdown", "mouse", 100, 100));
    s.win.dispatchEvent(ptr("pointerup", "mouse", 100, 100));
    expect(s.dm.selection()).toHaveLength(1);
  });
});
