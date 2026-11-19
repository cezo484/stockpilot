// Client for the Coinbase Tokenized Stocks API. The API is read-only
// and needs no key. Token symbols carry a trailing "c" (NVDAc, TSLAc),
// so lookups accept the plain ticker too: NVDA resolves to NVDAc.
//
// Only some tokens publish a NAV price. A token without one cannot be
// watched, and the caller gets an error instead of a made-up price.
import { TOKENIZED_STOCKS_API, DEFAULT_MAX_PRICE_AGE_MS } from './config.js';

export class ApiError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function listTokens(fetchImpl = fetch) {
  const res = await fetchImpl(TOKENIZED_STOCKS_API);
  if (!res.ok) {
    throw new ApiError(`Token list request failed: HTTP ${res.status}`);
  }
  const body = await res.json();
  if (!Array.isArray(body.tokens)) {
    throw new ApiError('Token list response has no tokens array');
  }
  return body.tokens;
}

// All tokens matching a ticker query. Matches the symbol itself, or the
// symbol with the trailing "c" suffix added, case-insensitive.
export function matchTokens(tokens, query) {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  return tokens.filter((t) => {
    const symbol = String(t.symbol || '').toUpperCase();
    return symbol === q || symbol === `${q}C`;
  });
}

// One token for a ticker, or an error when the ticker is unknown or
// matches more than one token.
export function findToken(tokens, query) {
  const matches = matchTokens(tokens, query);
  if (matches.length === 0) {
    throw new ApiError(`Unknown ticker "${query}"`);
  }
  if (matches.length > 1) {
    const names = matches.map((t) => t.symbol).join(', ');
    throw new ApiError(`Ticker "${query}" matches more than one token: ${names}`);
  }
  return matches[0];
}

// Read the NAV price off a token record. Refuses a missing price and
// refuses a price older than maxAgeMs. `now` is injectable for tests.
export function readPrice(token, now = Date.now(), maxAgeMs = DEFAULT_MAX_PRICE_AGE_MS) {
  if (token.nav_price == null || token.nav_price_updated_at == null) {
    throw new ApiError(`No price published for ${token.symbol}`);
  }
  const price = Number(token.nav_price);
  if (!Number.isFinite(price) || price <= 0) {
    throw new ApiError(`Bad price for ${token.symbol}: ${token.nav_price}`);
  }
  const updatedAt = Date.parse(token.nav_price_updated_at);
  if (Number.isNaN(updatedAt)) {
    throw new ApiError(`Bad price timestamp for ${token.symbol}: ${token.nav_price_updated_at}`);
  }
  const ageMs = now - updatedAt;
  if (ageMs > maxAgeMs) {
    const minutes = Math.round(ageMs / 60000);
    throw new ApiError(`Price for ${token.symbol} is stale: ${minutes} minutes old`);
  }
  return {
    symbol: token.symbol,
    price,
    updatedAt: new Date(updatedAt).toISOString(),
    ageMs: Math.max(0, ageMs),
    contractAddress: token.contract_address,
    decimals: token.decimals,
    multiplier: token.multiplier,
  };
}

// Full read: list, resolve, price. One call per poll.
export async function getPrice(ticker, { fetchImpl = fetch, maxAgeMs = DEFAULT_MAX_PRICE_AGE_MS, now = Date.now() } = {}) {
  const tokens = await listTokens(fetchImpl);
  const token = findToken(tokens, ticker);
  return readPrice(token, now, maxAgeMs);
}
