# Balance and sustainability methodology

## Purpose

Balance in a procedural RTS is not one global win rate. It is the absence of systematic traps across the cross-product of maps, law packs, starting side, doctrines, and strategic families.

Automated tournaments provide screening evidence. They cannot establish fun, interface clarity, human strategic diversity, or cognitive transfer. A production release or any release that claims balance or fun must combine simulation evidence with structured human playtests. A technical alpha may instead ship with an explicit limitations banner and no such claim, as v0.1 does.

## Tournament matrix

The required pull-request tournament executes at least 120 complete headless matches using the public `@axiarch/sim` API. The schedule should cover:

- a broad deterministic seed range;
- every shipped law pack;
- every shipped AI doctrine in both player slots;
- swapped starting sides for representative pairings;
- adjacent seeds to expose generator boundary errors;
- fixed regression seeds for previously discovered failures;
- mirrored or equivalent configurations where supported.

Nightly runs should increase the sample substantially and retain JSON output as a workflow artifact. Release candidates use a larger matrix and compare against the previous tagged baseline.

## Hard safety gates

These properties are binary failures, independent of win rate:

- no uncaught exception or invariant violation;
- every result identifies a valid seed/config/terminal reason;
- no determinism replay mismatch;
- no negative, non-integer or over-cap authoritative quantity;
- no illegal map connectivity or missing required starting access;
- no winner outside the configured player set;
- no mutation after terminal state;
- no match hidden or excluded from the report.

## Completion and duration

The headless harness uses a documented maximum tick budget. A match that reaches it is a stalemate, not a fabricated score victory.

Initial automated acceptance thresholds are conservative and must be tightened only from real distributions:

- at least 97% natural completion for a PR corpus;
- zero unexplained crashes or invariant failures;
- median duration above the degenerate-rush floor and below the intended cap;
- 95th percentile below the safety tick cap;
- no law/doctrine cell with repeated non-completion;
- terminal reasons recorded for 100% of runs.

A very fast match can be as suspicious as a stalemate. Repeated sub-floor results may indicate exposed starts, runaway combat arithmetic, or an AI that never establishes an economy.

## Both-side and matchup fairness

A finite 120-match sample is noisy. The runner therefore checks structural coverage and extreme dominance, not statistical perfection.

- both player slots must win at least once in a sufficiently symmetric corpus;
- both-side win share outside 20–80% is a PR investigation trigger when at least 40 decisive paired matches exist;
- no doctrine should exceed 80% across a sufficiently populated, side-balanced sample;
- no law pack should cause one start slot to exceed 80% across a sufficiently populated sample;
- results must be broken down by side, doctrine, law and terminal reason rather than only aggregated.

These are screening thresholds, not a claim that 50% is always the desired design. Faction asymmetry later requires confidence intervals, paired seeds, and matchup-specific targets.

## Map fairness

Before AI strength is considered, every competitive map must pass structural validation:

- each start is on traversable ground and has room for required initial placement;
- required resource classes are reachable;
- a traversable route exists between strategic regions;
- start-to-resource path cost lies within the configured tolerance;
- immediately accessible resource totals lie within tolerance;
- law-specific clues and counter materials are reachable by both sides;
- no neutral obstruction permanently seals a player in;
- renewable capacity and total usable material can sustain the intended match horizon.

When the simulation exposes metrics, the runner reports minimum accessible resource, resource ratio between sides, route cost, connected-region count, and remaining renewable capacity. Missing optional metrics are reported as unavailable, never silently invented.

## Economic sustainability

The economy should create expansion pressure without collapsing into exhaustion.

Signals of a sustainable match include:

- both AIs create workers/units or otherwise spend resources;
- resource stocks change over time rather than remaining permanently idle;
- total production is sufficient to contest the opponent;
- entity count remains bounded and falls after combat;
- renewable sources respect regeneration caps;
- decisive matches do not routinely end because both sides can no longer act.

The tournament runner checks the strongest invariants exposed by the public result/snapshot API. Richer telemetry may be added over time, but a missing metric must appear in `coverageNotes` so the report's limits remain visible.

## Determinism sampling

Replaying every large nightly match twice may waste compute, but PR confidence requires substantial coverage. The standard rule is:

- rerun at least 10% of matches, never fewer than 12;
- select a deterministic, evenly spaced sample anchored at the first corpus match (the 120-match release corpus samples seeds 1, 11, …, 111);
- require law and ordered-doctrine-pair coverage in the full corpus; the smaller replay sample is not claimed to repeat that entire matrix;
- compare terminal hash, winner, terminal reason, tick count, and accepted command/replay hash where exposed;
- immediately fail on the first mismatch and retain the reproducer.

The 120-match CI runner can use a higher sample or replay all matches if runtime remains acceptable.

## Balance change protocol

Every material numeric or AI change should attach:

1. a hypothesis stated before looking at final results;
2. baseline and candidate engine/content version;
3. paired seed/config corpus;
4. aggregate and stratified tables;
5. duration, completion and sustainability changes;
6. determinism/invariant status;
7. expected player-visible effect;
8. a rollback trigger.

Do not tune against the same tiny corpus indefinitely. Maintain separate development and holdout seeds, rotate holdout sets only with a recorded reason, and keep past failure seeds permanently.

## Human playtest gates

Test novices and experienced RTS players separately.

| Gate                | Evidence                                                     |
| ------------------- | ------------------------------------------------------------ |
| Basic loop          | novice gathers, produces and attacks without external manual |
| Outcome legibility  | player can identify major reason for a fight/economic result |
| Law adaptation      | plan changes meaningfully across seed/law family             |
| Strategic diversity | experienced players identify multiple credible openings      |
| Recoverability      | a mistake produces a readable, actionable counterfactual     |
| Interface load      | switching reflects strategy, not control friction            |
| Replay desire       | player voluntarily begins another unfamiliar seed            |

## Reading the JSON report

The tournament report contains:

- runner and simulation version information when available;
- exact arguments and timestamps;
- every individual match record;
- aggregate totals and duration percentiles;
- wins and completion by side, doctrine and law pack;
- invariant, sustainability and determinism findings;
- threshold evaluations;
- explicit coverage notes for unavailable API metrics.

Reports are evidence artifacts. They should be retained for release candidates and must never contain synthetic matches presented as executed results.
