import { describe, expect, it } from "vitest";
import { parseControlGroupKey } from "../../apps/web/src/game/controlGroups";

const key = (value: string, ctrlKey = false) => ({
  key: value,
  ctrlKey,
  altKey: false,
  metaKey: false,
  repeat: false,
});

describe("control-group keyboard mapping", () => {
  it("maps physical number-key values independent of Phaser event aliases", () => {
    expect(parseControlGroupKey(key("1", true))).toEqual({ group: 1, mode: "assign" });
    expect(parseControlGroupKey(key("9"))).toEqual({ group: 9, mode: "recall" });
  });

  it("ignores zero, modified, and repeated keys", () => {
    expect(parseControlGroupKey(key("0"))).toBeNull();
    expect(parseControlGroupKey({ ...key("2"), altKey: true })).toBeNull();
    expect(parseControlGroupKey({ ...key("2"), metaKey: true })).toBeNull();
    expect(parseControlGroupKey({ ...key("2"), repeat: true })).toBeNull();
  });
});
