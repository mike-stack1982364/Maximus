import { describe, expect, it } from "vitest";
import { actionRenderSignature } from "../../apps/web/src/game/uiSignatures";

describe("HUD render signatures", () => {
  it("changes when an epoch transition changes only an action cost", () => {
    const guildAdvance = [
      {
        id: "advance-epoch",
        label: "Advance",
        glyph: "✦",
        shortcut: "T",
        cost: "520 P 330 T 220 O 130 I",
        enabled: false,
      },
    ];
    const dominionAdvance = [{ ...guildAdvance[0]!, cost: "860 P 520 T 380 O 280 I" }];

    expect(actionRenderSignature(guildAdvance)).not.toBe(actionRenderSignature(dominionAdvance));
  });
});
