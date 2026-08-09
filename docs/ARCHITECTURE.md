# Technical architecture

## Goals

The architecture is optimized for four properties:

1. A complete RTS must run in a static browser deployment.
2. Every authoritative result must be replayable from seed and commands.
3. Headless matches must use the same rules as the visible client.
4. Content and laws must remain extensible without letting the renderer or AI bypass rules.

## Runtime topology

```mermaid
flowchart TD
    UI["Phaser client and semantic HUD"] -->|"versioned commands"| Host["simulation host"]
    Host -->|"ordered command batch"| Sim["@axiarch/sim"]
    Sim -->|"immutable snapshot and events"| Host
    Host --> UI
    AI["fog-limited AI doctrine"] -->|"same commands"| Sim
    Sim --> Replay["save and replay record"]
```

In the browser, the authoritative host runs in a dedicated Web Worker at 20 Hz. The UI exchanges correlated, versioned commands and receives complete fog-filtered snapshots at up to 10 Hz; save and replay captures are produced inside the same worker event turn. Tests and tournaments instantiate the same simulation package directly in Node. Neither presentation timing nor frame rate changes authoritative ticks.

## Package boundaries

### `@axiarch/protocol`

Owns serializable contracts shared by client, worker, tests, saves, and replays:

- game configuration and version identifiers;
- player commands and rejection reasons;
- snapshots and render events;
- terminal state;
- save and replay envelopes.

Protocol values are data only. A command must survive structured cloning and JSON serialization without losing meaning.

### `@axiarch/sim`

Owns all authoritative state and rules:

- fixed simulation tick;
- seeded random streams;
- map generation and validation;
- entity lifecycle and ownership;
- economy, construction, production, movement, combat, fog, AI, laws, and victory;
- invariant validation;
- save/restore and replay hashing;
- renderer-independent headless match execution.

The public API exposes a stateful simulation façade for interactive hosts plus pure helpers for creation, replay, and complete headless matches. Consumers must use the public API rather than importing private systems.

### `@axiarch/web`

Owns presentation and input adaptation:

- boot, menus, match lifecycle, camera, selection and commands;
- Phaser objects, interpolation, animation, and procedural visual effects;
- HUD, Atlas, accessibility preferences and result presentation;
- simulation scheduling and snapshot interpolation;
- local save/replay storage and PWA behavior.

It never mutates authoritative state. A command response confirms that a structurally valid envelope was scheduled. Ownership, visibility, resources, capacity, and other legality are evaluated on its execution tick; a command that became illegal can intentionally have no effect. Subsequent authoritative snapshots, not optimistic UI, are the final state.

The production build emits the Worker as a hashed asset and lists it in a generated precache manifest. The service worker fingerprints and populates the complete manifest into a new cache before activation, so installing the title shell is sufficient to start a first offline match. A Node worker-thread adapter exercises the actual production bundle through start, command, tick, pause, save, replay, and restore during release validation.

## Authoritative data rules

- Authoritative quantities are bounded integers.
- World positions use integers or documented fixed-point units.
- Systems iterate entities in stable numeric order.
- Unordered JavaScript object/set iteration is never used to resolve conflicts.
- The only randomness comes from named, serialized PRNG streams.
- Commands are ordered by tick, player, sequence, and a documented tie-break.
- Every external command is validated at execution time, not only in the UI.
- Snapshots are treated as immutable by consumers.
- Wall-clock time and `Math.random` are prohibited in `packages/sim`.

See [determinism](DETERMINISM.md) for the complete contract.

## Simulation step

A canonical tick follows a fixed ordering. Exact system names can evolve, but changing relative order is a deterministic schema change:

1. increment the authoritative tick and apply due commands in canonical order;
2. run the fog-limited AI and schedule its commands;
3. update weather, then regenerate law-affected resource nodes;
4. advance construction, then production queues and epoch research;
5. derive supply and formation cohesion;
6. update units, including orders, movement, gathering, combat, and observed evidence;
7. remove destroyed entities and resolve associated ownership/refund consequences;
8. refresh visibility on its fixed five-tick cadence;
9. evaluate conquest, convergence, Horizon, elimination, and the safety draw.

Development and headless hosts run invariant checks at explicit deterministic intervals. Worker snapshots are emitted after complete ticks. This ordering is protected by canonical replay and batching tests; changing it is a replay-schema change.

## State, events, and rendering

Snapshots contain current render-relevant state at a bounded cadence. Version 0.1 uses structured-cloned complete object snapshots; binary packing remains a measured optimization if payload profiling crosses the documented budget. Correlated worker responses carry command scheduling results, atomic saves, replays, and errors. The web client derives visual feedback from snapshot changes and interpolates position without feeding that interpolation back into simulation.

Effects are cosmetic and bounded. Removing every particle, sound, tween, or screen shake must leave the match result unchanged.

## AI boundary

AI decision code is conceptually a protocol client. Its observations are produced from the same visibility and knowledge model as a player. Doctrine configuration controls priorities, reaction delay, risk, and strategic diversity, not special access.

A useful review test is: could the AI's input be serialized and handed to an external bot without adding hidden state? If not, the boundary is suspect.

## Persistence

A version 0.1 save contains:

- save and protocol versions;
- game configuration and seed;
- current tick;
- complete authoritative state including PRNG streams;
- command sequence counters;
- selected content/law identifiers;
- pending and accepted command state required for exact continuation.

Loading must not invoke fresh generation or consume a random draw. Continuing a restored save with the same later commands must produce the same hashes as uninterrupted play.

A replay contains configuration, accepted human commands, the final tick, and final hash; deterministic AI decisions are regenerated. Replays are data, not executable code. Version 0.1 offers replay download but no user-facing replay/save import parser. Content fingerprints, migrations, checkpoint indexing, and pre-allocation import limits are production targets for the first release that accepts external files.

## Static hosting

GitHub Pages serves compiled HTML, CSS, JavaScript, and assets beneath the repository base path. The build must not assume `/`. All asset URLs, worker URLs, manifest scope, service-worker scope, and routing must respect the configured base.

No secret can be shipped in this client. Online accounts, trusted leaderboards, and authoritative multiplayer would require a separately authorized backend and threat model.

## Performance budgets

Correctness gates are hard; performance measurements are repeated because hosted runners vary.

| Area               |                                Vertical-slice target |
| ------------------ | ---------------------------------------------------: |
| Simulation         | stable 20 authoritative ticks/s at target entity cap |
| Presentation       |                60 FPS target, 30 FPS supported floor |
| Snapshot transport |          bounded payload; no unbounded event backlog |
| PR tournament      |         120 complete matches inside workflow timeout |
| Entity count       |    explicit hard cap; no monotonic leak after deaths |
| Bundle             |    documented budget and no accidental source assets |
| Persistence        |  save and replay size limits validated before import |

## Change protocol

Any change to command semantics, system order, PRNG draw count, compiled content, save format, or law arithmetic can change replay hashes. Once canonical runtime-content fingerprints exist, changes to that fingerprint join this list. Such a pull request must:

1. identify whether the change is intended;
2. add or update a minimal deterministic fixture;
3. document migration/compatibility behavior;
4. run the seed corpus and 120-match tournament;
5. avoid replacing a canonical hash merely to make CI green.

The decision record for this boundary is [ADR-0001](adr/0001-authoritative-deterministic-simulation.md).
