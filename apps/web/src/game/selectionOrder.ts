export interface Identified {
  readonly id: number;
}

export interface OwnedIdentified extends Identified {
  readonly ownerId: number | null;
}

/** Canonical world order is shared by action discovery and command targeting. */
export function canonicalSelection<T extends Identified>(
  worldEntities: readonly T[],
  selectedIds: ReadonlySet<number>,
): readonly T[] {
  return worldEntities.filter(({ id }) => selectedIds.has(id));
}

/** Commands may target only the player's entities, even in a mixed Shift-selection. */
export function canonicalOwnedSelection<T extends OwnedIdentified>(
  worldEntities: readonly T[],
  selectedIds: ReadonlySet<number>,
  ownerId: number,
): readonly T[] {
  return worldEntities.filter((entity) => entity.ownerId === ownerId && selectedIds.has(entity.id));
}
