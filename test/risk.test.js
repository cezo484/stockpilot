import test from 'node:test';
import assert from 'node:assert/strict';
import { assessPortfolioRisk, assessRuleRisk, parsePositions } from '../src/risk.js';

const rule = { side: 'buy', ticker: 'NVDAc', direction: 'below', threshold: 200, amountUsdc: 50 };

test('risk check flags a stale price as high risk', () => {
  const out = assessRuleRisk(rule, { price: 198, ageMs: 7 * 60 * 60 * 1000 });
  assert.equal(out.level, 'high');
  assert.equal(out.action, 'alert-and-review-only');
  assert.ok(out.warnings.some((w) => w.includes('stale')));
});

test('risk check reports threshold distance', () => {
  const out = assessRuleRisk(rule, { price: 210, ageMs: 1000 });
  assert.equal(out.distancePct, 5);
  assert.ok(out.checks.some((c) => c.name === 'threshold distance'));
});

test('risk check flags large planned amounts', () => {
  const out = assessRuleRisk({ ...rule, amountUsdc: 1500 }, { price: 210, ageMs: 1000 });
  assert.ok(out.warnings.some((w) => w.includes('$1,000')));
});

test('portfolio risk finds concentration', () => {
  const out = assessPortfolioRisk([{ ticker: 'NVDA', valueUsdc: 80 }, { ticker: 'MSFT', valueUsdc: 20 }]);
  assert.equal(out.level, 'high');
  assert.equal(out.largest.ticker, 'NVDA');
  assert.equal(out.largest.weightPct, 80);
});

test('portfolio risk accepts a balanced list', () => {
  const out = assessPortfolioRisk(parsePositions('NVDA:40,MSFT:35,AAPL:25'));
  assert.equal(out.totalUsdc, 100);
  assert.equal(out.level, 'medium');
});

test('risk check rejects a bad side or direction', () => {
  assert.throws(() => assessRuleRisk({ ...rule, side: 'hold' }, { price: 210 }), /side/);
  assert.throws(() => assessRuleRisk({ ...rule, direction: 'sideways' }, { price: 210 }), /direction/);
});

test('parsePositions rejects bad input', () => {
  assert.throws(() => parsePositions('NVDA'), /NVDA:60/);
});
