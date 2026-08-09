# ADR-0002: Bounded causal-law packs

- **Status:** Accepted
- **Date:** 2026-08-09

## Context

Axiarch's distinguishing mechanic is that worlds have different discoverable causal relationships. Fully random modifiers would undermine mastery, feel arbitrary, create unwinnable seeds, and be difficult to explain or balance.

## Decision

Approximately 70% of the RTS grammar remains stable. Variable behavior comes from curated, schema-validated compatible law packs. A pack is fixed for the match, uses declarative bounded effects, has redundant cues, requires legitimate evidence for Atlas disclosure, and declares counterplay and compatibility constraints.

Human and AI use the same authoritative implementation. Difficulty cannot reveal the hidden pack to the AI.

## Consequences

Positive:

- variation demands inference without erasing learned RTS skills;
- generated worlds remain auditable and reproducible;
- each law can be tested across maps, sides and doctrines;
- future tidal, ecological and logistics concepts can enter as controlled packs.

Costs:

- every pack needs design, semantic validation, signalling and tournament evidence;
- composition space grows faster than raw pack count;
- automatic solvability checks cannot replace human clarity testing.

## Rejected alternatives

- **Unbounded random bonuses:** large combinatorics but weak coherence and fairness.
- **Law changes during a match:** creates surprise by invalidating the player's model rather than testing it.
- **Fully revealed modifiers at start:** removes discovery and causal intervention.
- **Quiz confirmation:** violates the real-RTS product boundary.

## Verification

Content validation, modifier caps, start-access audits, law/doctrine tournament stratification, Atlas evidence tests, AI knowledge-boundary review, and separate novice/expert playtests protect this decision.
