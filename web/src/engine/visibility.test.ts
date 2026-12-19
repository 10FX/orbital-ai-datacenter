import { describe, expect, it } from "vitest";
import { visibleLink } from "./visibility";

describe("optical line of sight", () => {
  it("rejects trajectories through Earth even with unlimited optical range", () => {
    expect(visibleLink(-1.1, 0, 0, 1.1, 0, 0, 1, Infinity)).toBe(false);
    expect(visibleLink(-1, 1, 0, 1, 1, 0, 1, 5)).toBe(false);
  });
  it("checks the segment, including different orbital altitudes", () => {
    expect(visibleLink(1.05, 0, 0, 1.25, 0, 0, 1, 0.3)).toBe(true);
    expect(visibleLink(1.25, 0, 0, 1.05, 0, 0, 1, 0.1)).toBe(false);
    expect(visibleLink(-0.2, 1.01, 0, 0.2, 1.01, 0, 1, 0.4)).toBe(true);
    expect(visibleLink(0, 1.1, 0, 0, 1.1, 0, 1, 0.4)).toBe(false);
  });
});
