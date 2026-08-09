# Content schema

## Status and purpose

The JSON files under `content/` are auditable design records and the target interchange format for data-defined content. The authoritative simulation may initially compile equivalent typed constants for performance and implementation speed. A file becomes runtime content only when the loader validates it, fingerprints it, and includes it in deterministic tests.

Never imply that an example JSON file is active merely because it exists in the repository.

Schemas use JSON Schema 2020-12:

- `content/schema/law-pack.schema.json`
- `content/schema/scenario.schema.json`
- `content/schema/faction.schema.json`

Examples live under `content/examples/` and must validate structurally. Runtime semantic validators add constraints that JSON Schema cannot express cleanly.

## Global conventions

- IDs are stable lowercase kebab-case and never repurposed.
- All simulation quantities are integers.
- Durations are ticks, not milliseconds.
- Fractions use basis points (`10_000 = 100%`) or an explicitly named integer scale.
- Numeric effects declare minimum and maximum bounds.
- Arrays with semantic order document that order; otherwise loaders sort by ID.
- User-facing text is separate from IDs and can be localized later.
- Every content bundle declares a schema version and content version.
- Unknown fields fail validation in release content.

## Law packs

A law pack contains one coherent family of compatible causal effects. It is not a generic modifier list.

Required top-level fields:

| Field                   | Meaning                                        |
| ----------------------- | ---------------------------------------------- |
| `schemaVersion`         | parser contract version                        |
| `contentVersion`        | semantic revision of this pack                 |
| `id`, `title`, `family` | stable identity and player-facing label        |
| `designIntent`          | why the pack creates a strategic decision      |
| `weight`                | deterministic selection weight                 |
| `compatibility`         | included/excluded packs and required systems   |
| `signals`               | redundant perceptual cues                      |
| `effects`               | bounded cause → condition → result rules       |
| `evidence`              | observation thresholds and Atlas copy          |
| `counterplay`           | viable responses and necessary availability    |
| `audit`                 | maximum modifiers and solvability requirements |

Each effect uses declarative selectors and modifier operations. A new operation is engine code and requires deterministic tests; content cannot execute code or expressions.

Semantic validation must prove:

- each referenced signal, terrain, weather, unit/building tag, and counter exists;
- every modifier lies within pack and global caps;
- no effect can recursively trigger itself without a bounded cooldown/depth;
- evidence can occur under every supported map topology;
- required counter material or terrain is reachable from both starts;
- incompatible effects cannot be selected together;
- localized title/hint/effect text contains no hidden numeric payload before discovery.

## Scenarios

A scenario fixes map size, seed policy, player slots, AI doctrine, enabled law families, victory routes, and safety caps. It must not introduce simulation logic.

Runtime validation checks:

- unique player IDs and valid teams/controllers;
- bounds on dimensions, entities, ticks, resources, and population;
- at least two opposed non-neutral sides;
- at least one enabled victory route;
- every required resource/counter remains reachable;
- human-facing scenarios cannot silently grant AI hidden resources.

## Factions

A faction defines sidegrades over stable roles. It may alter availability, cost, production route, a bounded statistic, or an explicit active ability. It cannot replace the universal command language or make a law family irrelevant.

Every faction declares at least:

- identity and short strategic thesis;
- role/building substitutions;
- bounded modifiers with a trade-off;
- three intended opening families;
- accessibility notes for unique signals;
- counterplay and prohibited automatic answers.

Semantic release audit runs each faction on both sides of the seed/law corpus and checks that at least one opponent doctrine can defeat it.

## Planned deterministic content fingerprint

Version 0.1 does not load these JSON records at runtime and does not place a separate content fingerprint in saves, replays, or tournament reports. Before independently versioned runtime content ships, the loader must compute a fingerprint from canonical validated content:

1. parse JSON with size/depth/count limits;
2. validate schema and semantics;
3. normalize omitted defaults explicitly;
4. sort unordered records by stable ID;
5. serialize canonical keys and integer values;
6. hash with the engine-declared algorithm;
7. store the fingerprint in saves, replays, and tournament reports.

Whitespace, file ordering, and comments cannot affect the fingerprint. Changing a title alone may change the asset/localization bundle version but should not change authoritative simulation hashes unless the engine deliberately includes all content bytes.

## Content change checklist

- [ ] Schema and semantic validation pass.
- [ ] New IDs are stable and non-conflicting.
- [ ] All numeric values are bounded integers.
- [ ] At least two accessible signals communicate important effects.
- [ ] Law or faction includes viable counterplay.
- [ ] Both starts can reach required cues/materials on the map corpus.
- [ ] Canonical fingerprint change is expected and recorded.
- [ ] Twin, replay and save-continuation tests pass.
- [ ] 120-match tournament passes and report is stratified by new content.
- [ ] Human playtest explains the player-visible purpose.
