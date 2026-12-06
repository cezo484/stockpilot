// Risk checks for a conditional order plan. StockPilot is a research,
// alert and preparation tool: it never signs, never sends a transaction
// and never gives a buy or sell recommendation. These checks only flag
// conditions a user should review before approving anything themselves.
import { DEFAULT_MAX_PRICE_AGE_MS } from './config.js';

export class RiskError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RiskError';
  }
}

function finitePositive(value, name) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new RiskError(`${name} must be above zero`);
  return n;
}

export function assessRuleRisk(rule, reading = {}, options = {}) {
  if (!rule || (rule.side !== 'buy' && rule.side !== 'sell')) {
    throw new RiskError('side must be buy or sell');
  }
  if (rule.direction !== 'below' && rule.direction !== 'above') {
    throw new RiskError('direction must be below or above');
  }
  const price = finitePositive(reading.price ?? rule.triggerPrice ?? rule.threshold, 'price');
  const threshold = finitePositive(rule.threshold, 'threshold');
  const amountUsdc = finitePositive(rule.amountUsdc, 'amountUsdc');
  const ageMs = Number(reading.ageMs ?? 0);
  const maxPriceAgeMs = Number(options.maxPriceAgeMs ?? DEFAULT_MAX_PRICE_AGE_MS);
  const distancePct = Math.abs(price - threshold) / threshold * 100;
  const warnings = [];
  const checks = [];

  checks.push({ name: 'no signing', ok: true, detail: 'StockPilot prepares data only; the user approves from their own wallet.' });
  checks.push({ name: 'price freshness', ok: Number.isFinite(ageMs) && ageMs <= maxPriceAgeMs, detail: `Price age ${Math.round(ageMs / 1000)}s; limit ${Math.round(maxPriceAgeMs / 1000)}s.` });
  if (!Number.isFinite(ageMs) || ageMs > maxPriceAgeMs) warnings.push('Price is stale or has no usable age. Do not act on it.');

  checks.push({ name: 'threshold distance', ok: distancePct >= 0.25, detail: `Price is ${distancePct.toFixed(2)}% from the threshold.` });
  if (distancePct < 0.25) warnings.push('Price is very close to the threshold; small moves can flip the trigger.');

  checks.push({ name: 'order size', ok: amountUsdc <= 1000, detail: `Planned amount is $${amountUsdc} USDC.` });
  if (amountUsdc > 1000) warnings.push('Planned amount is above $1,000. Review pool depth and slippage before any approval.');

  warnings.push('NAV is a reference price, not a guaranteed trade price. Check the live pool before approving.');
  warnings.push('Tokenized stocks are not available to US users and give economic exposure only, not shareholder rights.');

  const level = warnings.some((w) => w.includes('stale')) ? 'high' : warnings.length > 2 ? 'medium' : 'low';
  return {
    ticker: rule.ticker,
    side: rule.side,
    direction: rule.direction,
    threshold,
    price,
    amountUsdc,
    distancePct: Number(distancePct.toFixed(4)),
    level,
    checks,
    warnings,
    action: 'alert-and-review-only',
  };
}

export function assessPortfolioRisk(positions) {
  if (!Array.isArray(positions) || positions.length === 0) throw new RiskError('positions must be a non-empty array');
  const cleaned = positions.map((p) => ({
    ticker: String(p?.ticker || '').toUpperCase(),
    valueUsdc: finitePositive(p?.valueUsdc, 'valueUsdc'),
  })).filter((p) => p.ticker);
  for (const p of cleaned) {
    if (!/^[A-Z0-9.\-]{1,12}$/.test(p.ticker)) {
      throw new RiskError(`Bad ticker: ${p.ticker}`);
    }
  }
  if (cleaned.length === 0) throw new RiskError('positions must include tickers');
  const totalUsdc = cleaned.reduce((sum, p) => sum + p.valueUsdc, 0);
  const weighted = cleaned.map((p) => ({ ...p, weightPct: Number((p.valueUsdc / totalUsdc * 100).toFixed(2)) }));
  const largest = [...weighted].sort((a, b) => b.weightPct - a.weightPct)[0];
  const warnings = [];
  if (largest.weightPct >= 50) warnings.push(`${largest.ticker} is ${largest.weightPct}% of the portfolio. Concentration risk is high.`);
  if (weighted.length === 1) warnings.push('Only one position is listed. Diversification cannot be assessed.');
  if (totalUsdc > 10000) warnings.push('Portfolio value is above $10,000. Review custody, pool depth and tax reporting before acting.');
  return {
    totalUsdc: Number(totalUsdc.toFixed(2)),
    positions: weighted,
    largest,
    level: largest.weightPct >= 50 ? 'high' : largest.weightPct >= 35 ? 'medium' : 'low',
    warnings,
    action: 'research-only',
  };
}

export function parsePositions(text) {
  if (typeof text !== 'string' || text.trim() === '') throw new RiskError('Give positions like NVDA:60,MSFT:40');
  return text.split(',').map((part) => {
    const [ticker, value] = part.split(':').map((s) => s && s.trim());
    if (!ticker || !value) throw new RiskError('Give positions like NVDA:60,MSFT:40');
    return { ticker, valueUsdc: finitePositive(value, 'valueUsdc') };
  });
}
