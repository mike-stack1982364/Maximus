import { describe, expect, it } from "vitest";
import { minimapOwnerShape, ownerAssistSymbol } from "../../apps/web/src/game/visualLanguage";

describe("color-independent ownership language", () => {
  it("uses distinct geometry for friendly and hostile entities", () => {
    const friendly = ownerAssistSymbol(1, 1);
    const hostile = ownerAssistSymbol(2, 1);
    expect(friendly).not.toBe("");
    expect(hostile).not.toBe("");
    expect(friendly).not.toBe(hostile);
  });

  it("does not mark neutral resources", () => {
    expect(ownerAssistSymbol(null, 1)).toBe("");
  });

  it("uses friendly circles and hostile triangles on the assisted minimap", () => {
    expect(minimapOwnerShape(1, 1, true)).toBe("circle");
    expect(minimapOwnerShape(2, 1, true)).toBe("triangle");
    expect(minimapOwnerShape(null, 1, true)).toBe("square");
    expect(minimapOwnerShape(2, 1, false)).toBe("square");
  });
});
