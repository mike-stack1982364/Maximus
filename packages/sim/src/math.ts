/**
 * Applies an exact rational multiplier over a deterministic phase cycle while
 * returning integers every tick. Across `denominator` consecutive phases the
 * sum is exactly `base * numerator`.
 */
export function periodicScale(
  base: number,
  numerator: number,
  denominator: number,
  phase: number,
): number {
  const safeBase = Math.max(0, Math.trunc(base));
  const safeNumerator = Math.max(0, Math.trunc(numerator));
  const safeDenominator = Math.max(1, Math.trunc(denominator));
  const product = safeBase * safeNumerator;
  const quotient = Math.trunc(product / safeDenominator);
  const remainder = product % safeDenominator;
  const normalizedPhase =
    ((Math.trunc(phase) % safeDenominator) + safeDenominator) % safeDenominator;
  return quotient + (normalizedPhase < remainder ? 1 : 0);
}

/** Locale-independent UTF-16 code-unit ordering for authoritative tie-breaks. */
export function compareOrdinal(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
