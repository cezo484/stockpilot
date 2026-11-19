// A rule is one conditional order: side, ticker, direction, threshold,
// amount. It starts watching, fires once when the price crosses the
// threshold, and never fires twice.
import { randomUUID } from 'node:crypto';

export function createRule(parsed, id = randomUUID()) {
  return {
    id,
    side: parsed.side,
    ticker: parsed.ticker,
    direction: parsed.direction,
    threshold: parsed.threshold,
    amountUsdc: parsed.amountUsdc,
    contractAddress: parsed.contractAddress,
    decimals: parsed.decimals,
    status: 'watching',
    createdAt: new Date().toISOString(),
    triggeredAt: null,
    triggerPrice: null,
  };
}

// Pure check: does this price fire this rule? A rule that already fired
// or was cancelled stays quiet.
export function evaluate(rule, price) {
  if (rule.status !== 'watching') {
    return { fired: false, reason: `rule is ${rule.status}` };
  }
  if (!Number.isFinite(price)) {
    return { fired: false, reason: 'price is not a number' };
  }
  const hit = rule.direction === 'below' ? price < rule.threshold : price > rule.threshold;
  return hit
    ? { fired: true, price, reason: `price ${price} crossed ${rule.direction} ${rule.threshold}` }
    : { fired: false, price, reason: `price ${price} has not crossed ${rule.direction} ${rule.threshold}` };
}

// Mark a rule fired. Callers do this once, right after preparing the swap.
export function markTriggered(rule, price, now = new Date()) {
  rule.status = 'triggered';
  rule.triggeredAt = now.toISOString();
  rule.triggerPrice = price;
  return rule;
}

export function describe(rule) {
  const verb = rule.side === 'buy' ? 'Buy' : 'Sell';
  return `${verb} $${rule.amountUsdc} of ${rule.ticker} when the price goes ${rule.direction} $${rule.threshold}`;
}
