import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  TIER_NAMES,
  TIER_THRESHOLDS,
  DEFAULT_TIER,
  HIGHEST_TIER,
  VALID_TIERS,
  isValidTier,
  determineTier,
  isHighestTier,
  computeTier,
  calculateTierProgress,
} from "../src/domain/policies/tier-policy.js";
import { computeTier as loyaltyComputeTier } from "../src/loyalty.js";
import { serializeCustomer } from "../src/qr.js";

test("tier policy is pure JavaScript with no infrastructure or UI imports", () => {
  const source = readFileSync(new URL("../src/domain/policies/tier-policy.js", import.meta.url), "utf8");
  assert.equal(/^\s*import\s/m.test(source), false);
  assert.equal(/neon|postgresql|\bpg\b|cloudflare|Request|Response|ui\//i.test(source.replace(/\/\*[\s\S]*?\*\//g, "")), false);
});

test("tier thresholds follow the canonical Bronze/Silver/Gold rules", () => {
  assert.deepEqual(TIER_THRESHOLDS, [
    { name: "برونزي", min: 0 },
    { name: "فضي", min: 300 },
    { name: "ذهبي", min: 1000 },
  ]);
  assert.equal(DEFAULT_TIER, "برونزي");
  assert.equal(HIGHEST_TIER, "ذهبي");
  assert.equal(VALID_TIERS.size, 3);
  assert.equal(isValidTier(TIER_NAMES.BRONZE), true);
  assert.equal(isValidTier(TIER_NAMES.SILVER), true);
  assert.equal(isValidTier(TIER_NAMES.GOLD), true);
  assert.equal(isValidTier("بلاتيني"), false);
});

test("exact tier boundary points: 299, 300, 301 and 999, 1000, 1001", () => {
  assert.equal(determineTier(0), "برونزي");
  assert.equal(determineTier(299), "برونزي");
  assert.equal(determineTier(300), "فضي");
  assert.equal(determineTier(301), "فضي");
  assert.equal(determineTier(999), "فضي");
  assert.equal(determineTier(1000), "ذهبي");
  assert.equal(determineTier(1001), "ذهبي");

  assert.deepEqual(computeTier(299), { tier: "برونزي", nextTier: "فضي", min: 0, max: 300 });
  assert.deepEqual(computeTier(300), { tier: "فضي", nextTier: "ذهبي", min: 300, max: 1000 });
  assert.deepEqual(computeTier(301), { tier: "فضي", nextTier: "ذهبي", min: 300, max: 1000 });
  assert.deepEqual(computeTier(999), { tier: "فضي", nextTier: "ذهبي", min: 300, max: 1000 });
  assert.deepEqual(computeTier(1000), { tier: "ذهبي", nextTier: null, min: 1000, max: 1000 });
  assert.deepEqual(computeTier(1001), { tier: "ذهبي", nextTier: null, min: 1000, max: 1000 });
});

test("highest tier progress and refund-related tier recalculation", () => {
  assert.equal(isHighestTier(999), false);
  assert.equal(isHighestTier(1000), true);
  assert.equal(isHighestTier(2500), true);

  const gold = calculateTierProgress(1200);
  assert.equal(gold.tier, "ذهبي");
  assert.equal(gold.nextTier, null);
  assert.equal(gold.isHighest, true);
  assert.equal(gold.pointsRemaining, 0);
  assert.equal(gold.progressPercent, 100);

  // Simulating a refund lowering points from 1000 -> 999 and 300 -> 299.
  assert.equal(determineTier(1000 - 1), "فضي");
  assert.equal(determineTier(300 - 1), "برونزي");
  const silverProgress = calculateTierProgress(650);
  assert.equal(silverProgress.tier, "فضي");
  assert.equal(silverProgress.pointsRemaining, 350);
  assert.equal(silverProgress.progressPercent, 50);
});

test("negative, null, undefined, and invalid point inputs resolve safely", () => {
  for (const invalid of [-500, -1, NaN, Infinity, -Infinity, null, undefined, "", "abc"]) {
    assert.deepEqual(computeTier(invalid), { tier: "برونزي", nextTier: "فضي", min: 0, max: 300 });
    const progress = calculateTierProgress(invalid);
    assert.equal(progress.points, 0);
    assert.equal(progress.progressPercent, 0);
    assert.equal(progress.pointsRemaining, 300);
    assert.equal(progress.isHighest, false);
  }
});

test("loyalty re-export and customer serialization match canonical tier policy", () => {
  assert.equal(loyaltyComputeTier, computeTier);
  for (const points of [0, 299, 300, 999, 1000, 1500]) {
    const serialized = serializeCustomer({ id: 1, full_name: "Test", points }, { scope: "customer" });
    const expected = calculateTierProgress(points);
    assert.equal(serialized.tier, expected.tier);
    assert.equal(serialized.nextTier, expected.nextTier);
    assert.equal(serialized.min, expected.min);
    assert.equal(serialized.max, expected.max);
    assert.equal(serialized.isHighest, expected.isHighest);
    assert.equal(serialized.pointsRemaining, expected.pointsRemaining);
    assert.equal(serialized.progressPercent, expected.progressPercent);
  }
});
