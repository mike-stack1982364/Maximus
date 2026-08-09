## Player-visible outcome

<!-- What changes for a player? If infrastructure-only, state the reliability/release outcome. -->

## Scope and boundaries

- Affected packages/directories:
- Protocol/save/content version impact:
- Deterministic behavior intentionally changed: yes / no
- Out of scope:

## Evidence

- [ ] `pnpm format:check`
- [ ] `pnpm lint`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm simulate:ci`
- [ ] `pnpm build`

Attach the tournament report or summarize exact seed corpus, completion, duration, wins, invariant checks and deterministic replay coverage when simulation behavior changes.

## Design and quality review

- [ ] AI uses legal commands and player-limited knowledge only.
- [ ] New authoritative values are bounded integers.
- [ ] New state is serialized and hashed if it affects future play.
- [ ] Causal effects are fixed, redundantly signalled, bounded and counterable.
- [ ] Keyboard, zoom, contrast, reduced motion and non-color signalling were considered.
- [ ] Assets are original/procedural or present in `ASSET_MANIFEST.json`.
- [ ] Public copy makes no unsupported IQ, clinical or guaranteed-transfer claim.

## Risk and rollback

<!-- What could regress, how would we notice, and what is the safest rollback? -->

## Manual verification

<!-- Exact browser/game steps and observed result. -->
