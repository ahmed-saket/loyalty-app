/**
 * Canonical loyalty tier domain policy.
 *
 * Pure JavaScript module with zero infrastructure, database, HTTP,
 * Cloudflare, or UI dependencies. This is the single source of truth
 * for tier thresholds, identification, next-tier lookup, and progress.
 */

export const TIER_NAMES = Object.freeze({
  BRONZE: "برونزي",
  SILVER: "فضي",
  GOLD: "ذهبي",
});

export const TIER_THRESHOLDS = Object.freeze([
  Object.freeze({ name: TIER_NAMES.BRONZE, min: 0 }),
  Object.freeze({ name: TIER_NAMES.SILVER, min: 300 }),
  Object.freeze({ name: TIER_NAMES.GOLD, min: 1000 }),
]);

export const DEFAULT_TIER = TIER_NAMES.BRONZE;
export const HIGHEST_TIER = TIER_NAMES.GOLD;
export const VALID_TIERS = new Set(TIER_THRESHOLDS.map((entry) => entry.name));

function sanitizePoints(points) {
  const numeric = Number(points);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return Math.floor(numeric);
}

/**
 * Returns whether the given string is a recognized loyalty tier name.
 */
export function isValidTier(tier) {
  return VALID_TIERS.has(tier);
}

/**
 * Returns the canonical tier name for a point balance.
 * Negative, null, undefined, or non-numeric inputs safely resolve to Bronze.
 */
export function determineTier(points) {
  const pts = sanitizePoints(points);
  let matched = TIER_THRESHOLDS[0];
  for (const entry of TIER_THRESHOLDS) {
    if (pts >= entry.min) matched = entry;
  }
  return matched.name;
}

/**
 * Returns whether the given point balance has reached the highest tier.
 */
export function isHighestTier(points) {
  return determineTier(points) === HIGHEST_TIER;
}

/**
 * Computes tier metadata preserving the existing API contract:
 * `{ tier, nextTier, min, max }`.
 */
export function computeTier(points) {
  const pts = sanitizePoints(points);
  for (let i = TIER_THRESHOLDS.length - 1; i >= 0; i--) {
    const current = TIER_THRESHOLDS[i];
    if (pts >= current.min) {
      const next = TIER_THRESHOLDS[i + 1] || null;
      return {
        tier: current.name,
        nextTier: next ? next.name : null,
        min: current.min,
        max: next ? next.min : current.min,
      };
    }
  }
  const first = TIER_THRESHOLDS[0];
  const second = TIER_THRESHOLDS[1] || first;
  return { tier: first.name, nextTier: second.name, min: first.min, max: second.min };
}

/**
 * Computes full tier progress details for customer cards and reporting.
 */
export function calculateTierProgress(points) {
  const pts = sanitizePoints(points);
  const info = computeTier(pts);
  if (!info.nextTier) {
    return {
      ...info,
      points: pts,
      isHighest: true,
      pointsRemaining: 0,
      progressPercent: 100,
    };
  }
  const span = Math.max(1, info.max - info.min);
  const rawPct = ((pts - info.min) / span) * 100;
  return {
    ...info,
    points: pts,
    isHighest: false,
    pointsRemaining: Math.max(0, info.max - pts),
    progressPercent: Math.min(100, Math.max(0, rawPct)),
  };
}
