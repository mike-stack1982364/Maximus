/** Small serializable PRNG. All random decisions in the simulation flow through it. */
export class DeterministicRng {
  private value: number;

  public constructor(seed: number) {
    this.value = normalizeSeed(seed);
  }

  public static fromState(state: number): DeterministicRng {
    const rng = new DeterministicRng(1);
    rng.value = state >>> 0;
    return rng;
  }

  public get state(): number {
    return this.value >>> 0;
  }

  public nextUint32(): number {
    // xorshift32 has a non-zero 2^32-1 period and exactly specified uint32 math.
    let x = this.value >>> 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.value = x >>> 0;
    return this.value;
  }

  public int(minInclusive: number, maxExclusive: number): number {
    const span = Math.max(1, Math.trunc(maxExclusive) - Math.trunc(minInclusive));
    return Math.trunc(minInclusive) + (this.nextUint32() % span);
  }

  public chance(numerator: number, denominator: number): boolean {
    const safeDenominator = Math.max(1, Math.trunc(denominator));
    const safeNumerator = Math.max(0, Math.min(safeDenominator, Math.trunc(numerator)));
    return this.nextUint32() % safeDenominator < safeNumerator;
  }
}

export function normalizeSeed(seed: number): number {
  const integer = Number.isFinite(seed) ? Math.trunc(seed) : 1;
  const normalized = integer >>> 0;
  return normalized === 0 ? 0x9e3779b9 : normalized;
}

/** Coordinate noise that does not advance simulation RNG state. */
export function coordinateHash(seed: number, x: number, y: number, salt = 0): number {
  let value = normalizeSeed(seed) ^ Math.imul(x + 0x632be5ab, 0x9e3779b1);
  value ^= Math.imul(y + 0x85157af5, 0x85ebca77);
  value ^= Math.imul(salt + 0x165667b1, 0xc2b2ae3d);
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return value >>> 0;
}
