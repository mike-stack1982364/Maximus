import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { DeterministicRng, coordinateHash, normalizeSeed } from "@axiarch/sim";

describe("deterministic PRNG", () => {
  it("matches the canonical xorshift32 vector", () => {
    const rng = new DeterministicRng(1);
    expect(Array.from({ length: 5 }, () => rng.nextUint32())).toEqual([
      270_369, 67_634_689, 2_647_435_461, 307_599_695, 2_398_689_233,
    ]);
  });

  it("normalizes every zero representation away from the absorbing state", () => {
    expect(normalizeSeed(0)).toBe(0x9e37_79b9);
    expect(normalizeSeed(2 ** 32)).toBe(0x9e37_79b9);
    expect(normalizeSeed(Number.NaN)).not.toBe(0);
  });

  it("restores a stream without consuming a draw", () => {
    const first = new DeterministicRng(0x1234_5678);
    for (let index = 0; index < 37; index += 1) first.nextUint32();
    const restored = DeterministicRng.fromState(first.state);
    expect(Array.from({ length: 64 }, () => restored.nextUint32())).toEqual(
      Array.from({ length: 64 }, () => first.nextUint32()),
    );
  });

  it("keeps bounded integer draws inside their half-open interval", () => {
    fc.assert(
      fc.property(
        fc.integer(),
        fc.integer({ min: -100_000, max: 100_000 }),
        fc.integer({ min: 1, max: 10_000 }),
        (seed, minimum, span) => {
          const value = new DeterministicRng(seed).int(minimum, minimum + span);
          expect(Number.isInteger(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(minimum);
          expect(value).toBeLessThan(minimum + span);
        },
      ),
      { numRuns: 1_000 },
    );
  });

  it("defines exact chance boundaries", () => {
    for (let seed = 1; seed <= 128; seed += 1) {
      expect(new DeterministicRng(seed).chance(0, 100)).toBe(false);
      expect(new DeterministicRng(seed).chance(100, 100)).toBe(true);
    }
  });

  it("uses stateless coordinate noise", () => {
    const tuples = Array.from({ length: 256 }, (_, index) => [
      coordinateHash(77, index - 100, index * 3, 9),
      coordinateHash(77, index - 100, index * 3, 9),
    ]);
    expect(tuples.every(([left, right]) => left === right)).toBe(true);
    expect(new Set(tuples.map(([value]) => value)).size).toBeGreaterThan(250);
  });
});
