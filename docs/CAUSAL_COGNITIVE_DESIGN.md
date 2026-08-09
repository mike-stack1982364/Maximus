# Causal and cognitive design

## Design thesis

Axiarch maximizes reasoning demand by making the RTS simulation itself the problem space. The player does not leave the match to solve symbolic exercises. Instead, they must decide which information to gather, infer a bounded causal structure, act under opportunity cost, and revise a live strategy while an opponent is doing the same.

The product claim is deliberately narrow:

> Axiarch is engineered to repeatedly exercise fluid-reasoning operations in an interactive strategy environment.

It does **not** claim to raise IQ, guarantee transfer, diagnose or treat a condition, or substitute for education or clinical care. Any broader causal claim requires independent, preregistered controlled research.

## Causal Grammar Engine

Each match is generated from two layers.

### Stable layer

Approximately 70% of the grammar remains universal: costs mean cost, units retain roles, gathering and production are conserved, fog limits information, and terrain retains its basic categories. This layer lets skill accumulate.

### Variable layer

Approximately 30% comes from one compatible law pack. A pack is a curated causal graph, not a bag of unrelated modifiers. It defines:

- environmental preconditions;
- observable cues;
- bounded effects;
- which entity or terrain classes are affected;
- evidence thresholds for the Atlas;
- AI-observable knowledge state;
- at least one counter and one non-applicable boundary;
- compatibility exclusions with other laws.

The mapping is seeded and fixed for the entire match. Weather can change state; the meaning of weather cannot secretly change.

## Law acceptance rubric

A law ships only if it passes all of the following:

| Property        | Question                                               | Hard failure example                                            |
| --------------- | ------------------------------------------------------ | --------------------------------------------------------------- |
| Coherence       | Do effects arise from one interpretable relation?      | three unrelated bonuses share a name                            |
| Legibility      | Are cause, affected target, and consequence signalled? | hidden damage multiplier                                        |
| Stability       | Does the mapping remain fixed?                         | rain helps farms early and harms them later without a new cause |
| Boundedness     | Are modifier and duration capped?                      | compounding output grows without limit                          |
| Counterplay     | Can either side respond with normal RTS actions?       | one starting biome decides the winner                           |
| Discoverability | Can ordinary play provide evidence?                    | only source code reveals the rule                               |
| Redundancy      | Are at least two accessible signals available?         | color alone communicates the effect                             |
| Symmetry        | Do human and AI use the same rule implementation?      | bot reads the hidden pack identifier                            |
| Compatibility   | Does the composed graph remain solvable?               | two laws remove every viable route                              |
| Strategic depth | Does it change a decision, not just arithmetic?        | invisible +2% with no timing or positioning implication         |

## Example law family: porous rain

This example shows the intended relational structure; exact shipped values remain content-versioned.

```mermaid
flowchart TD
    Rain["Sustained rain"] --> Wet["Porous ground saturates"]
    Wet --> Farm["Farms gain moisture"]
    Wet --> Heavy["Heavy formations slow"]
    Wet --> Base["Unreinforced foundations weaken"]
    Stable["Rock and roads"] --> Counter["Stable movement and construction"]
```

One observed rain event can therefore inform several plans. A player may relocate a heavy assault, protect a porous-ground expansion, time farm investment, infer why an enemy is gathering reinforcement material, or bait a fight onto stable ground. The point is relational reuse, not remembering a trivia answer.

## Evidence and Atlas states

The Atlas is an external memory for facts earned in the match. It reduces arbitrary memory burden while preserving inference.

| State     | Minimum meaning                                         | UI treatment                                 |
| --------- | ------------------------------------------------------- | -------------------------------------------- |
| Unknown   | no legitimate observation                               | no rule text                                 |
| Clue      | a cue or single relevant outcome was seen               | qualitative observation, uncertainty visible |
| Supported | repeated evidence or intervention narrowed the relation | affected classes and direction may be shown  |
| Confirmed | configured evidence criterion was met                   | exact player-facing effect and boundaries    |

Evidence is player-specific under fog. The AI maintains the same conceptual knowledge states. Spectator and replay tools may expose omniscient information only when clearly labelled and outside live play.

## Mechanic-to-reasoning map

| Reasoning operation     | In-world demand                                               | Anti-shortcut design                              | Observable telemetry                       |
| ----------------------- | ------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------ |
| Rule induction          | infer a law from cues and outcomes                            | packs recombine across seeds                      | time/evidence before first exploitation    |
| Causal intervention     | build or route to test a prediction                           | observation sometimes leaves ambiguity            | cost and information gained per experiment |
| Relational integration  | combine terrain, weather, unit role and logistics             | no single modifier decides combat                 | number of relevant relations at a decision |
| Working-memory updating | maintain current fronts and stale enemy information           | Atlas stores confirmed facts, not live intentions | scouting refresh and plan changes          |
| Inhibition              | avoid reacting to every raid or clue                          | repeated retasking has opportunity cost           | cancelled commitments and recovery         |
| Task switching          | manage economy, scouting, production and combat               | live goals are spatially separated                | switch timing and idle-state reduction     |
| Counterfactual planning | compare attack timing, route and composition                  | forecast signals are incomplete but lawful        | avoided exposure and alternative route use |
| Opponent modelling      | infer intent from structures, resource pressure and sightings | fog prevents direct queue inspection              | composition changes after evidence         |
| Analogical transfer     | recognize a causal family on a new seed                       | parameters/context vary within bounds             | performance on unseen seed families        |
| Model revision          | abandon a disproven plan                                      | failure is recoverable and explained              | time from contradiction to adaptation      |

Raw actions per minute are not a proxy for reasoning quality. Stronger signals are decision efficiency, calibration, recovery, strategic diversity, and generalization to unseen seeds.

## Difficulty without cognitive overload

Depth should scale through relations, not obscurity. Difficulty can increase:

- number of simultaneously relevant fronts;
- length of a causal chain;
- delay between cause and consequence;
- ambiguity among initially plausible hypotheses;
- cost of intervention;
- opponent adaptation depth;
- staleness of information;
- planning horizon.

It should not increase by hiding base controls, renaming identical bonuses, demanding mandatory click speed, or changing numerical rules without evidence.

## Protecting mastery and fairness

Procedural variation is bounded by stable invariants:

- the counter skeleton remains recognizable;
- every start has access to the resources and counters needed to play;
- the same law affects both players under the same conditions;
- law clues are present near both starts within audited tolerances;
- no pack invalidates all three strategic families of economy, positioning, and force;
- every modifier declares a cap and cannot recursively multiply itself;
- a player can win through better stable RTS execution even without perfect law inference.

If the best action is always “identify the law first,” discovery has become a tax. Some seeds should reward immediate pressure, defensive growth, or map control while learning occurs incidentally.

## Post-match learning

The result view may show:

- a replay timeline from either side's legitimate knowledge view;
- when clues became visible and when the Atlas updated;
- major resource and production bottlenecks;
- composition and route changes;
- decisive counter or law interactions;
- a counterfactual prompt framed as analysis, never scored as a test.

This view should help a player understand “why that happened” and voluntarily try another seed. It must not grade intelligence or infer a psychological diagnosis.

## Research boundary

If scientific validation is later pursued, research instrumentation remains outside core gameplay. A credible study would preregister outcomes, include active controls, separate trained-task skill from far transfer, report null results, and avoid selecting only favorable measures. Until such evidence exists, public copy remains limited to exercise and design intent.
