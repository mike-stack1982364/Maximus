# Axiarch execution plan

## Current objective

Ship a deterministic single-player **technical-alpha vertical slice** of **Axiarch: Empires of the Unwritten** on GitHub Pages. The slice must support a complete RTS match, procedural causal worlds, legitimate AI, replayable seeds, offline play, and automated balance evidence. “Proof of fun” remains a human-playtest question, not a claim inferred from bot tournaments.

## Delivery gates

- [x] Deterministic 20 Hz simulation, state hashing, save/restore, and replay.
- [x] Fair procedural maps, four-resource economy, settlement construction, production, epochs, combat, fog, and victory.
- [x] Three readable causal-law families with automatic Atlas evidence.
- [x] Fog-bound opponent AI with economy, scouting, expansion, composition, attack, retreat, and objective decisions.
- [x] Interactive Phaser client with selection, orders, camera, minimap, HUD, tutorial, accessibility controls, and results.
- [x] At least 100 complete headless simulations with no crashes, deadlocks, impossible starts, or invariant failures.
- [x] Strict checks, Pages deployment workflow, PWA support, documentation, provenance, and reproducible build.

## Frozen release evidence

- 120/120 asserted matches completed naturally across all shipped map sizes, doctrines, doctrine pairs, and causal laws.
- 0 invariant, map-access, sustainability, replay, or deterministic-twin failures; 12/12 replay audits matched.
- Production Worker bundle smoke passed start, command, live ticking, pause, atomic save, replay export, and hash-identical restore.
- Strict formatting, lint, TypeScript, unit/integration, production-build, provenance, and workflow gates pass.

Human novice playtesting, assistive-technology review, browser performance profiling, audio, campaign content, and route-preference tuning remain post-v0.1 product gates; they are not inferred from AI simulations.

## Scope guard

Version 0.1 is single-player, desktop-browser-first, and deliberately excludes accounts, authoritative multiplayer, cloud saves, and paid or clinical cognition claims.
