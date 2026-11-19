import test from 'node:test';
import assert from 'node:assert/strict';
import { createRule, evaluate, markTriggered, describe } from '../src/rules.js';

const baseRule = {
  side: 'buy',
  ticker: 'NVDAc',
  direction: 'below',
  threshold: 200,
  amountUsdc: 50,
  contractAddress: '0xb20000000000000000000078ee7ce2fE4908108C',
  decimals: 8,
};

test('below fires when price is under the threshold', () => {
  const rule = createRule(baseRule, 'r1');
  assert.equal(evaluate(rule, 199.99).fired, true);
});

test('below does not fire at the threshold', () => {
  const rule = createRule(baseRule, 'r2');
  assert.equal(evaluate(rule, 200).fired, false);
});

test('below does not fire above the threshold', () => {
  const rule = createRule(baseRule, 'r3');
  assert.equal(evaluate(rule, 210).fired, false);
});

test('above fires when price is over the threshold', () => {
  const rule = createRule({ ...baseRule, direction: 'above', threshold: 300 }, 'r4');
  assert.equal(evaluate(rule, 300.01).fired, true);
  assert.equal(evaluate(rule, 300).fired, false);
  assert.equal(evaluate(rule, 290).fired, false);
});

test('a triggered rule never fires again', () => {
  const rule = createRule(baseRule, 'r5');
  assert.equal(evaluate(rule, 150).fired, true);
  markTriggered(rule, 150, new Date('2026-11-19T12:00:00Z'));
  assert.equal(rule.status, 'triggered');
  assert.equal(rule.triggerPrice, 150);
  assert.equal(rule.triggeredAt, '2026-11-19T12:00:00.000Z');
  assert.equal(evaluate(rule, 100).fired, false);
});

test('a cancelled rule stays quiet', () => {
  const rule = createRule(baseRule, 'r6');
  rule.status = 'cancelled';
  assert.equal(evaluate(rule, 100).fired, false);
});

test('a non-number price does not fire', () => {
  const rule = createRule(baseRule, 'r7');
  assert.equal(evaluate(rule, NaN).fired, false);
});

test('describe prints a readable rule', () => {
  const rule = createRule(baseRule, 'r8');
  assert.equal(describe(rule), 'Buy $50 of NVDAc when the price goes below $200');
  const sell = createRule({ ...baseRule, side: 'sell', direction: 'above', threshold: 300 }, 'r9');
  assert.equal(describe(sell), 'Sell $50 of NVDAc when the price goes above $300');
});
