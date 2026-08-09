# Determinism contract

Determinism is a product feature: it makes saves trustworthy, replays exact, AI tournaments reproducible, bugs shrinkable, and balance evidence auditable.

## Formal contract

For a fixed engine/content version, game configuration `G`, initial seed `S`, and ordered command sequence `C`, the authoritative state after tick `t` must be identical:

\[
\operatorname{State}(G,S,C,t)_a = \operatorname{State}(G,S,C,t)_b
\]

for every supported execution of that version, independent of render frame rate, wall-clock scheduling, or whether the simulation ran interactively, headlessly, from a save, or from replay.

The state hash is evidence for this equality. It is not the state itself and does not replace invariant checks.

## Required rules

### Time

- Simulation advances only through explicit fixed ticks.
- Wall-clock values, animation frames, `Date`, timers, and browser visibility never enter authoritative calculations.
- The browser pauses explicitly when it cannot service ticks; it does not run an unbounded catch-up burst.

### Numbers

- Authoritative quantities are bounded integers.
- Fractions use explicit fixed-point scales and documented rounding.
- Multiplication checks intermediate bounds before truncation.
- `NaN`, `Infinity`, implicit string coercion, and floating trigonometry are prohibited in authoritative state.

### Randomness

- `Math.random` is prohibited in the simulation.
- Each match starts from an explicit seed.
- PRNG state is serialized in saves and included in state hashing.
- Random choice from collections first establishes a stable order.
- Adding a cosmetic draw cannot consume an authoritative random number.
- Named streams are preferred for map, law, AI, and combat so unrelated systems do not perturb each other.

### Ordering

- Entities resolve in stable numeric-ID order unless a documented command order supersedes it.
- Commands include stable player/sequence ordering.
- Pathfinding tie-breaks by an explicit coordinate/node rule.
- Simultaneous damage and death follow one documented phase order.
- Maps, sets, and object keys are copied into a stable order before conflict resolution or hashing.
- Authoritative string IDs use an explicit ordinal UTF-16 code-unit comparator. `localeCompare` is prohibited because host locale and ICU data are not part of the match configuration.

### Serialization

- Serialization is canonical: semantically identical state produces identical bytes or canonical object ordering before hashing.
- Derived caches are either excluded and deterministically rebuilt, or serialized and verified.
- Save/load consumes no random draws.
- Unsupported versions fail clearly rather than guessing.

## State hash contents

The hash input should include everything capable of changing future play:

- config, protocol/save version, and seed;
- current tick and terminal state;
- PRNG stream states;
- entity IDs, generations, components and lifecycle queues;
- resources, population, queues, cooldowns, paths and targets;
- map, weather and causal-law state;
- AI doctrine, observations, memory and scheduled decisions;
- visibility/knowledge state and pending accepted commands.

Pure renderer state, local UI preferences, particles, camera, interpolation, audio, and telemetry are excluded.

## Verification matrix

| Test                      | Construction                             | Required equality                                 |
| ------------------------- | ---------------------------------------- | ------------------------------------------------- |
| twin run                  | same seed/config, same command stream    | hash at checkpoints and terminal state            |
| replay                    | record commands, rebuild from tick zero  | every recorded checkpoint hash                    |
| save continuation         | serialize at midpoint, restore, continue | uninterrupted and restored hashes                 |
| scheduling                | different batches of `step(n)`           | equal state at equal ticks                        |
| presentation independence | headless vs browser-host command record  | authoritative terminal hash                       |
| seed separation           | adjacent seeds                           | valid but generally distinct map/law fingerprints |
| malformed command         | invalid wire envelope inserted           | explicit rejection; no unintended state mutation  |
| infeasible command        | valid envelope, illegal at execute tick  | deterministic no-op; no unintended state mutation |

At least a representative subset of tournament matches is replayed twice. A mismatch retains the seed, config, command record, first divergent tick, and both hashes.

Version 0.1 compiles runtime content into the engine and does not yet record a separate content fingerprint in saves, replays, or tournament reports. A canonical content fingerprint becomes part of the hash and compatibility contract before independently versioned or imported runtime content ships.

## Shipped invariants and production targets

Determinism can reproduce the same bug perfectly. Version 0.1's executable `assertInvariants()` checks:

- tile and per-player visibility dimensions match the configured map;
- ticks and the entire authoritative state tree contain integers where required;
- entity and node counts, IDs, owners, positions, health, construction, cohesion, and resource-node amounts remain valid and bounded;
- player IDs are unique, resources remain non-negative and capped, and computed population remains bounded;
- unit and building type IDs exist in the compiled content definitions.

Generation-aware live references, occupancy indexes, explicit queue-cost conservation, path-connectivity audits, law-cap audits, terminal immutability, and creation-event accounting are production invariant targets. Tests cover several of these behaviors at their public boundaries, but v0.1 does not misrepresent them as one comprehensive runtime assertion.

## Diagnosing divergence

1. Re-run the exact seed/config/commands with invariant assertions enabled.
2. Compare checkpoint hashes to find the first divergent interval.
3. Bisect ticks, then commands within the first interval.
4. Dump canonical state for only the differing systems/entities.
5. Check iteration order, PRNG draw count, integer rounding, command scheduling, and cache rebuilds.
6. Add the minimized reproducer as a permanent regression test.

Never solve a divergence by updating an expected hash before explaining the state change.

## Compatibility policy

During early development, a simulation change may intentionally invalidate old replay hashes. Once a public version is tagged:

- patch releases preserve save/replay compatibility unless a critical correctness issue is documented;
- migrations are pure, versioned, bounded, and tested from fixture saves;
- replays identify the engine/content version they require;
- the client does not silently reinterpret old commands under new semantics.

## Review checklist

- [ ] No new use of wall clock or ambient randomness.
- [ ] New collections have stable resolution order.
- [ ] New authoritative numbers are bounded integers.
- [ ] New state is serialized and hashed if it can affect the future.
- [ ] Save/restore does not regenerate it.
- [ ] Command and protocol versions are handled deliberately.
- [ ] At least one twin/replay/save-continuation test covers the change.
- [ ] Tournament seeds and invariant assertions pass.
