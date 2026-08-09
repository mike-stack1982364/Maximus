# 120-match verification record

## Outcome

The required Axiarch headless tournament passed every asserted gate on 9 August 2026.

- **120/120 matches resolved naturally**; no safety-cap draw or stalemate.
- **0 execution errors, invariant failures, map-audit failures, or sustainability failures.**
- **Player 1 won 59; Player 2 won 61**—a 49.17%/50.83% side split.
- All **5 AI doctrines**, **25 ordered doctrine pairings**, and **9 shipped causal laws** were exercised.
- **12/12 sampled matches** reproduced under a twin run, direct host run, and exact command replay.
- The simulation processed **188,335 transport-accepted, scheduled AI commands** and **4,129 explicit invariant sweeps**. Execution-time legality may still make a scheduled order a deterministic no-op.
- Maps retained **64.57% of aggregate resource-node capacity** at match termination.

The complete per-match record is [tournament-120.json](../../simulation-results/tournament-120.json).

After the final presentation, accessibility, and offline-update hardening pass, the exact 120-seed corpus was run again against the frozen release tree without overwriting this retained JSON. That 191.33-second confirmation reproduced every aggregate above—including the 59/61 side split, 20/100 route split, 188,335 scheduled commands, 4,129 invariant sweeps, and 12/12 determinism audits—with every asserted gate passing.

## Reproduction command

Run from the repository root with Node.js 24 and frozen dependencies:

```bash
node --import tsx tools/simulate.ts \
  --matches 120 \
  --assert \
  --json simulation-results/tournament-120.json
```

The runner's default safety horizon is 12,000 ticks, or 10 simulated minutes at 20 ticks per second. Every match in this corpus resolved before the cap; 95% resolved by tick 7,561.

## Corpus

| Dimension              | Coverage                                               |
| ---------------------- | ------------------------------------------------------ |
| Seeds                  | integers 1 through 120                                 |
| Map sizes              | 40×30, 56×42, and 72×54; exactly 40 matches each       |
| AI doctrines           | adaptive, raider, fortress, investigator, expansionist |
| Ordered doctrine pairs | all 25; each executed 4 or 5 times                     |
| Law families           | material, weather, ecology in every match              |
| Individual laws        | all 9 shipped laws; each selected 36–44 times          |
| Victory routes enabled | conquest, convergence, horizon                         |
| Determinism sample     | 12 evenly distributed matches                          |

The doctrine counts total 240 player-slots: adaptive 49, raider 49, fortress 49, investigator 49, and expansionist 44.

## Completion and outcomes

| Metric                 |         Result |
| ---------------------- | -------------: |
| Natural completion     | 120/120 (100%) |
| Stalemates / cap draws |              0 |
| Player 1 wins          |             59 |
| Player 2 wins          |             61 |
| Convergence victories  |             20 |
| Horizon victories      |            100 |
| Conquest victories     |              0 |
| Minimum ticks          |          2,828 |
| Median ticks           |          6,801 |
| 95th-percentile ticks  |          7,561 |
| Maximum ticks          |         11,378 |
| Wall-clock runner time | 192.44 seconds |

The absence of a conquest result in this AI corpus is recorded as a balance observation, not hidden or recategorized. Conquest remained enabled in every match, but objective and beacon routes resolved first.

A separate conquest-only regression executed the actual public headless engine with seed 2 and adaptive AI on both sides. Player 2 destroyed every rival command seat at tick 10,741 with terminal hash `fc95c95fdc76cb2e` and the terminal reason “Emberwake destroyed every rival command seat.” This proves that the conquest mechanism can resolve under the current AI; it does not establish equal attractiveness when all three routes compete. Human playtests must still determine conquest timing, signalling, and counterplay quality.

## Causal-law coverage

| Law                      | Matches selected |
| ------------------------ | ---------------: |
| atmosphere-gale-lanes    |               39 |
| atmosphere-thermal-lift  |               44 |
| atmosphere-veiled-arcs   |               37 |
| geology-deep-foundations |               40 |
| geology-resonant-heights |               36 |
| geology-thermal-forge    |               44 |
| hydrology-siltways       |               38 |
| hydrology-skywell        |               38 |
| hydrology-verdant-rain   |               44 |

Each match selected exactly one fixed law from each family. The runner read actual selected-law metadata from `HeadlessMatchResult`; it did not infer or synthesize selection.

## Gates

| Gate                           | Required                              | Result              |
| ------------------------------ | ------------------------------------- | ------------------- |
| Executed corpus                | 120                                   | pass: 120           |
| Execution errors               | 0                                     | pass: 0             |
| Invariant checks               | at least 2 per match                  | pass: 4,129 total   |
| Natural completion             | at least 97%                          | pass: 100%          |
| Both starting sides win        | each side at least once               | pass: 59 / 61       |
| Extreme side dominance         | largest side at most 80%              | pass: 50.83%        |
| Doctrine coverage              | all 5                                 | pass: 5             |
| Shipped map-size coverage      | all 3                                 | pass: 3 (40 each)   |
| Ordered doctrine-pair coverage | all 25                                | pass: 25            |
| Causal-law coverage            | all 9                                 | pass: 9             |
| Map fairness                   | no structural failure                 | pass: 0 failures    |
| Resource sustainability        | no invalid/exhausted terminal economy | pass: 0 failures    |
| Twin/direct/replay determinism | 12 sampled, 0 failures                | pass: 12 / 0        |
| Active AI                      | commands in every match               | pass: 188,335 total |

Map audits used the actual seeded generator and checked connected starts, reachability of all four resource classes, node bounds and uniqueness, local starting-resource ratios, and positive total capacity. Sustainability used authoritative final player stockpiles and resource-node totals.

## Artifact integrity

The retained JSON has this SHA-256 digest:

```text
91d637f07f1be071deedff8cd2b3114220f5f5f50ddb97604bb1c6ed36318962  simulation-results/tournament-120.json
```

To verify:

```bash
sha256sum simulation-results/tournament-120.json
```

Regenerating the report intentionally changes `generatedAt`, wall-clock durations, and therefore the file digest. Deterministic correctness is evaluated through the authoritative per-match hashes and replay comparisons, not by expecting two report files to be byte-identical.

## What this proves

This run is strong evidence that the tested engine corpus:

- completes without headless deadlock across the sampled seeds and doctrines;
- permits both starting sides to win;
- preserves structural map access and bounded resource state;
- executes all shipped law families and AI doctrines;
- reproduces sampled match state exactly through multiple public simulation paths;
- remains suitable for automated CI and nightly regression screening.

## What this does not prove

Automated AI matches cannot establish:

- that a human finds the game easy to learn, fun, or engaging over repeated sessions;
- that controls, causal signals, pacing, or failure explanations are clear to novices;
- accessibility with real assistive technology;
- long-term metagame balance beyond this finite corpus;
- that every victory route is equally attractive to humans;
- cognitive transfer, IQ gain, or any clinical effect;
- browser rendering, PWA, offline, or device performance.

Those remain separate browser, accessibility, performance, and structured human-playtest gates. The raw report makes these limits explicit rather than converting simulation success into unsupported product claims.
