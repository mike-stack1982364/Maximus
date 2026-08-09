# Axiarch: Empires of the Unwritten

**Axiarch** is an original, deterministic browser real-time strategy game about building a civilization that fits the laws of an unfamiliar world. Gather resources, grow a settlement, scout through fog, field combined arms, and discover causal interactions that change which plans work on each seed.

> **Status:** technical-alpha vertical slice. Automated tests establish deterministic operation, completion, and invariant safety; they do not substitute for human usability, accessibility, performance, or fun testing.

> The map is the problem, player action is the reasoning, and victory is the answer.

The game is not a quiz and does not interrupt play with cognitive tests. Its reasoning comes from ordinary RTS decisions: allocating workers, reading terrain, testing world laws, managing production, choosing counters, maintaining several fronts, and revising a plan when evidence changes.

## Play

The production client is designed for static deployment on GitHub Pages and can also be run locally:

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite. This technical alpha is a single-player skirmish against an AI opponent. GitHub Pages cannot provide a trusted game server, so online accounts, authoritative multiplayer, and global leaderboards are intentionally outside this slice.

## Match objective

Every match combines a stable RTS foundation with one fixed, seeded law pack. The stable layer includes economy, construction, production, exploration, combat, advancement, territory, and victory. The variable layer changes a bounded set of relationships among weather, terrain, infrastructure, resources, and units.

The current vertical slice enables three victory routes: destroy every rival command seat (**Conquest**), hold two world nexuses long enough to synchronize them (**Convergence**), or construct and defend a late-epoch Horizon beacon (**Horizon**). A safety horizon reports an explicit draw instead of inventing a score winner.

The automatic Atlas records causal evidence the player has legitimately observed. It does not reveal hidden laws or ask questions.

## Controls

| Action                           | Pointer                | Keyboard                                   |
| -------------------------------- | ---------------------- | ------------------------------------------ |
| Select                           | Primary click / drag   | Number keys recall assigned groups         |
| Add to selection                 | Shift + click          | —                                          |
| Context move, gather, or attack  | Secondary click        | Context hotkeys shown in the command panel |
| Move camera                      | Edge pan / middle drag | Arrow keys or WASD                         |
| Zoom                             | Wheel                  | —                                          |
| Pause                            | Pause control          | `Space`                                    |
| Game speed                       | HUD selector           | —                                          |
| Assign / recall group            | —                      | `Ctrl` + `1`–`9` / `1`–`9`                 |
| Focus command seat / idle worker | —                      | `Home` / `.`                               |
| Cancel / close                   | Secondary UI action    | `Escape`                                   |

The client includes reduced motion, a high-contrast UI palette, color-assist ownership symbols, scalable UI, and keyboard routes for non-spatial interface operations. The current procedural vertical slice ships without gameplay audio, so no critical state depends on hearing. See [controls and accessibility](docs/CONTROLS_ACCESSIBILITY.md) for the shipped baseline, production targets, and known limitations.

## What makes a world different?

Approximately 70% of the strategic grammar is stable. The remaining 30% is selected from compatible causal-law families. Laws never mutate during a match. Each meaningful effect must be:

- fixed by the seed;
- bounded so it cannot erase counterplay;
- signalled through at least two channels;
- observable through ordinary play;
- recorded only after legitimate evidence;
- used identically by human and AI simulation rules.

This design preserves learnable mastery while preventing one memorized build order from solving every world. Read [causal and cognitive design](docs/CAUSAL_COGNITIVE_DESIGN.md) for the exact product claims and safety boundaries.

## Repository map

```text
apps/web            Phaser/Vite presentation, input, HUD and simulation host
packages/protocol   Versioned commands, snapshots, saves and replay contracts
packages/sim        Authoritative deterministic simulation and headless API
content             Schemas and auditable data examples
tools               Headless tournament and repository utilities
tests               Cross-package determinism, invariant and balance tests
docs                Gameplay, architecture, quality and design contracts
.github              CI, Pages deployment, nightly simulation and templates
```

The simulation is authoritative. The renderer requests commands and displays snapshots; it cannot mutate state. AI uses the same command path, resources, visibility constraints, and causal evidence as the player.

## Quality commands

```bash
pnpm format:check       # formatting without mutation
pnpm lint               # architectural and code-quality rules
pnpm typecheck          # strict TypeScript project references
pnpm test               # unit and integration suite
pnpm simulate:ci        # 120 complete seeded headless matches
pnpm build              # production GitHub Pages client
pnpm smoke:worker       # exercise the emitted authoritative Worker bundle
pnpm validate           # every required release gate above
```

Run a larger tournament and retain machine-readable evidence:

```bash
node --import tsx tools/simulate.ts \
  --matches 480 \
  --assert \
  --json simulation-results/tournament.json
```

The runner checks completion, invariant safety, duration, stalemates, both-side wins, resource and map sustainability, doctrine/law coverage, and deterministic replay. It exits non-zero when an asserted gate fails; it never fabricates results.

The retained [120-match verification record](docs/verification/TOURNAMENT_120.md) completed 120/120 matches with zero stalemates or invariant, map, sustainability, and replay failures.

## Engineering guarantees

- fixed-rate integer-authoritative simulation;
- seeded PRNG only—never `Math.random` inside the simulation;
- stable entity and system iteration order;
- versioned serializable commands and snapshots;
- replay hashes for deterministic regression detection;
- save/restore continuation parity;
- bounded resources, population and entity counts;
- map accessibility and starting-resource audits;
- renderer-independent headless execution;
- no hidden-state AI shortcuts.

The exact contract and debugging procedure are in [determinism](docs/DETERMINISM.md). Runtime boundaries are in [architecture](docs/ARCHITECTURE.md).

## Evidence and product language

Axiarch is engineered to repeatedly **exercise** rule induction, causal intervention, relational integration, visuospatial planning, working-memory updating, task switching, inhibition, and opponent modelling. It does not claim to raise IQ, treat a condition, or guarantee broad cognitive transfer. Any stronger claim would require a separately preregistered controlled study.

## Development and balance

Pull requests must preserve `pnpm validate`. Balance changes require seed-corpus evidence, not a single anecdotal match. The nightly workflow runs a broader tournament and uploads the full JSON report for inspection. See [balance methodology](docs/BALANCE_METHOD.md) and [testing and release](docs/TESTING_RELEASE.md).

## Documentation

- [Gameplay specification](docs/GAMEPLAY.md)
- [Technical architecture](docs/ARCHITECTURE.md)
- [Determinism contract](docs/DETERMINISM.md)
- [Causal and cognitive design](docs/CAUSAL_COGNITIVE_DESIGN.md)
- [Controls and accessibility](docs/CONTROLS_ACCESSIBILITY.md)
- [Balance methodology](docs/BALANCE_METHOD.md)
- [Content schema](docs/CONTENT_SCHEMA.md)
- [Testing and release](docs/TESTING_RELEASE.md)

## Intellectual property and assets

Axiarch is an original project. Do not copy names, prose, numeric tables, audiovisual assets, interface composition, or trade dress from other games. Every shipped asset must be original procedural output or listed with its license and provenance in `ASSET_MANIFEST.json`.

The repository is presently source-available for its owner under the terms in [LICENSE](LICENSE). Third-party attribution is recorded in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
