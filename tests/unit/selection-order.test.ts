import { describe, expect, it } from "vitest";
import {
  canonicalOwnedSelection,
  canonicalSelection,
} from "../../apps/web/src/game/selectionOrder";

describe("selection action targeting", () => {
  it("uses canonical world order regardless of click insertion order", () => {
    const entities = [
      { id: 10, type: "citadel" },
      { id: 20, type: "stable" },
      { id: 30, type: "range" },
    ];
    const newestFirst = new Set([30, 10]);
    const ordered = canonicalSelection(entities, newestFirst);
    expect(ordered.map(({ id }) => id)).toEqual([10, 30]);
    expect(ordered[0]?.type).toBe("citadel");
  });

  it("omits stale selected IDs", () => {
    expect(canonicalSelection([{ id: 1 }], new Set([1, 999]))).toEqual([{ id: 1 }]);
  });

  it("targets the canonical friendly producer in a hostile-first mixed selection", () => {
    const entities = [
      { id: 3, type: "hostile-citadel", ownerId: 2 },
      { id: 8, type: "stable", ownerId: 1 },
      { id: 12, type: "worker", ownerId: 1 },
    ];
    const mixedSelection = new Set([3, 8]);

    expect(canonicalOwnedSelection(entities, mixedSelection, 1)).toEqual([entities[1]]);
  });
});
