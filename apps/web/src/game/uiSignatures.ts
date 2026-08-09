import type { GameAction } from "./view";

/** Every field rendered by the command dock participates in its cache key. */
export function actionRenderSignature(actions: readonly GameAction[]): string {
  return actions
    .map(({ id, enabled, label, glyph, shortcut, cost }) =>
      [id, String(enabled), label, glyph, shortcut ?? "", cost ?? ""].join(":"),
    )
    .join("|");
}
