# Gameplay specification

## Product promise

Axiarch is a real-time civilization strategy game in which the player must both build an empire and infer how a seeded world behaves. All learning happens through scouting, construction, movement, weather, resource flow, and combat. There is no question-and-answer layer.

This document separates the **vertical-slice contract**—what must work end to end now—from the **production target**—systems that may be expanded only after the slice remains fun and deterministic.

## Vertical-slice contract

A complete match must provide:

1. A seeded, connected competitive map with two opposed starts.
2. Worker allocation and renewable or sufficiently durable resource access.
3. Construction and production decisions with explicit integer costs.
4. Scouting and incomplete information.
5. At least three strategically distinguishable combat roles.
6. An AI that issues legal commands without hidden resource or state access.
7. One fixed causal-law pack with visible, bounded effects.
8. A victory and defeat state reachable through ordinary play.
9. Pause, speed control, restart, and a match result summary.
10. Exact replay/save evidence for every simulation command.

Anything missing from this list is a release blocker. Extra content is not a substitute for a complete loop.

## Core loop

```mermaid
flowchart TD
    A["Scout the world"] --> B["Observe evidence"]
    B --> C["Choose a model"]
    C --> D["Allocate and command"]
    D --> E["Read consequences"]
    E --> A
```

The loop operates at several timescales:

- **Seconds:** select, position, focus fire, retreat, and change formation.
- **Minutes:** alter worker allocation, expand, change composition, test a law.
- **Match:** decide advancement timing, supply topology, strategic doctrine, and victory route.
- **Across seeds:** transfer a causal family without assuming its exact parameters.

## Stable strategic grammar

The player should be able to retain mastery between seeds. These relationships remain stable unless a mode explicitly says otherwise:

- workers gather, construct, and can be reassigned;
- costs and queues create opportunity cost;
- movement, attack range, health, armor, and damage retain their meanings;
- scouts trade direct power for information and mobility;
- heavy force concentration creates economic and positioning risks;
- fog distinguishes current visibility from stale knowledge;
- production requires valid ownership, resources, population, and placement;
- destroying the opposing command seat resolves the vertical-slice match.

## Match phases

| Phase   | Expected play                                     | Strategic pressure              | Failure mode to prevent                    |
| ------- | ------------------------------------------------- | ------------------------------- | ------------------------------------------ |
| Claim   | establish economy, reveal local routes            | prioritization                  | deterministic opening with no alternatives |
| Read    | encounter first law clue, scout rival             | inference and information value | law reads as random bonus                  |
| Commit  | choose expansion, composition and timing          | opportunity cost                | one unit or rush dominates all seeds       |
| Reframe | respond to counter, weather or deeper interaction | inhibition and model revision   | early mistake makes recovery impossible    |
| Resolve | coordinate economy and decisive force             | multi-front integration         | endless replenishment or passive stalemate |

The simulation tournament does not prove these phases are fun. It proves only that the underlying state space can complete safely across a broad corpus. Human gates remain mandatory.

## Economy and sustainability

The production design uses four conceptual resources: provisions, timber, ore, and insight. A smaller vertical slice may expose a subset, but it must retain meaningful conversion and bottleneck decisions.

Economic sustainability means:

- each start can reach required resource classes;
- neither player begins with an unreachable or catastrophically inferior economy;
- a normal AI can support workers and military without exhausting all usable resources before a match can resolve;
- renewable sources regenerate only within explicit caps;
- no gather, refund, cancel, or destruction route creates resources from nothing;
- exhaustion creates pressure to expand rather than an unavoidable dead state.

The headless tournament records final stocks, total gathered/spent when exposed, unit production, map accessibility, and terminal reason. Thresholds are defined in [balance methodology](BALANCE_METHOD.md).

## Combat readability

The intended role skeleton is Scout, Line, Guard, Skirmisher, Rider, and Siege. The first slice may implement fewer roles, but every shipped role must have:

- one sentence describing its purpose;
- at least one favorable and one unfavorable interaction;
- a distinct silhouette and selection label;
- explicit attack, protection, movement, and range values;
- a counter that remains available under every compatible law pack;
- feedback that identifies why a major modifier applied.

World laws may alter context but cannot erase identity. A rain law can make heavy formations slower on porous ground; it cannot silently invert every counter.

## Causal-law play

A law pack is chosen by seed and fixed for the match. The player progresses through four knowledge states:

1. **Unknown:** no legitimate evidence has been observed.
2. **Clue:** a relevant environmental sign or event has been witnessed.
3. **Supported:** repeated observation or intervention narrows the relationship.
4. **Confirmed:** the precise player-facing rule is available in the Atlas.

The Atlas is memory support, not an oracle. It records what was seen, uncertainty when applicable, and a concise effect statement. It never asks the player to restate a rule.

Every causal effect needs counterplay. For example, a porous-ground rain pack may reward farms in wet soil but slow heavy units and weaken some foundations. Counterplay can include alternate routes, light formations, reinforcement, drainage, timing, or taking the fight on stable ground.

## AI legitimacy

The AI is allowed to be fast and systematic. It is not allowed to cheat through privileged state.

It may use:

- its current visible snapshot;
- its own stale observations and Atlas evidence;
- deterministic doctrine state;
- legal commands available to a player;
- difficulty-specific reaction delay and planning depth.

It may not read:

- currently hidden enemy positions or queues;
- the opponent's stockpiles through simulation internals;
- unobserved causal-law parameters;
- future PRNG draws;
- renderer-only information unavailable in the protocol.

Tournament equality does not itself prove fog legitimacy; dedicated tests and code review must enforce this boundary.

## End states and anti-stalemate policy

A match completes when one side satisfies the configured victory condition or a documented safety adjudication occurs. A tick cap is a test harness guard, not a normal gameplay victory route.

If a headless match reaches the cap:

- report `stalemate` or the exact engine reason;
- retain seed, doctrines, law pack, terminal hash, and replay;
- do not silently choose a winner from score;
- shrink or replay the seed to identify production, pathfinding, combat, or objective deadlock;
- treat excessive cap frequency as a release failure.

## Production expansion gates

Additional factions, epochs, victory routes, formations, campaigns, and law families enter only when:

- the current corpus remains deterministic;
- no existing strategic family is invalidated;
- the 120-match PR tournament still completes within its budget;
- the broader nightly sample shows no dominant doctrine/law interaction;
- novice and experienced playtesters can explain important outcomes;
- controls and signalling remain comprehensible.

This is how the project stays sustainable over time: new content composes with stable rules, and every addition is required to prove safety and counterplay before release.
