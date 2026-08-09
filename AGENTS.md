# Axiarch repository contract

## Architectural boundaries

- `packages/sim` is authoritative, deterministic, renderer-independent TypeScript. It must not import Phaser, browser DOM APIs, wall-clock time, or `Math.random`.
- `packages/protocol` owns serializable command/snapshot contracts shared by the worker and client.
- `apps/web` may render and request commands but may never mutate authoritative simulation state.
- All authoritative quantities use bounded integers. Systems iterate entities in stable numeric order.
- AI uses the same commands, resources, visibility, and causal evidence as a player. Never read hidden enemy state.

## Product boundaries

- Gameplay must remain a real RTS: no question/answer cognitive exercises.
- World laws are fixed for a match, redundantly signalled, bounded, and counterable.
- Do not copy Age of Empires names, audiovisual assets, prose, numeric tables, interface composition, or trade dress.
- Shipped visuals and audio must be original procedural output or have an entry in `ASSET_MANIFEST.json`.
- Public copy may say the game exercises reasoning operations; it must not promise IQ gains.

## Required checks

Run `pnpm validate` before publishing. At minimum, every change must preserve strict type-checking, deterministic replay hashes, simulation invariants, content validation, a production build, and the 120-match CI tournament.

## Editing discipline

- Preserve unrelated work.
- Add commands through the versioned protocol.
- Update docs and tests with player-visible or deterministic behavior changes.
- Prefer small pure functions and data-defined content over hidden special cases.
