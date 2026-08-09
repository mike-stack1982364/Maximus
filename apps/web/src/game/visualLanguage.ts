/** Distinct geometry accompanies team colour when color assistance is enabled. */
export function ownerAssistSymbol(ownerId: number | null, viewerId: number): string {
  if (ownerId === null) return "";
  return ownerId === viewerId ? "●" : "▲";
}

export type MinimapOwnerShape = "circle" | "triangle" | "square";

export function minimapOwnerShape(
  ownerId: number | null,
  viewerId: number,
  colorAssist: boolean,
): MinimapOwnerShape {
  if (!colorAssist || ownerId === null) return "square";
  return ownerId === viewerId ? "circle" : "triangle";
}
