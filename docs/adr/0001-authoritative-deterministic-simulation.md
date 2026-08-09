# ADR-0001: Authoritative deterministic simulation

- **Status:** Accepted
- **Date:** 2026-08-09

## Context

The game must support browser play, exact replays, reliable local saves, legitimate AI, fast headless tournaments, and reproducible bug reports. Letting Phaser objects or frame timing own gameplay would couple rules to rendering and make those requirements fragile.

## Decision

`@axiarch/sim` is the sole authority for economy, map, movement, combat, fog, AI, causal laws and victory. It is renderer-independent TypeScript, advances through explicit fixed ticks, uses bounded integers and seeded PRNG state, and exposes versioned protocol commands and snapshots.

The browser normally hosts it in a Web Worker. Node tournaments instantiate the same package directly. Phaser renders snapshots and adapts input but never mutates authoritative state.

## Consequences

Positive:

- exact saves, replays and deterministic regression hashes;
- headless execution much faster than rendering;
- presentation effects cannot change results;
- AI can be audited through the same command boundary;
- a future networking model has a credible deterministic base.

Costs:

- system order, PRNG draws and serialization require discipline;
- worker protocol adds integration complexity;
- authoritative floating-point convenience is restricted;
- protocol/content changes need explicit compatibility decisions.

## Rejected alternatives

- **Phaser scene as game state:** fastest prototype, but couples results to presentation lifecycle.
- **Variable timestep:** visually convenient, but breaks reproducible command timing.
- **Separate simplified tournament model:** fast, but produces balance evidence about a different game.
- **Server-authoritative launch:** incompatible with zero-cost static GitHub Pages scope and not needed for single player.

## Verification

Twin-run, replay, save-continuation, scheduling-equivalence, invariant and 120-match tournament gates protect this decision.
