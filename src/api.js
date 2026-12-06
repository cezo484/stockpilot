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

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

// A price timestamp slightly ahead of the local clock can be clock skew.
// Anything further in the future is not a usable "fresh" price.
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

// The token list is small JSON. Cap the body so a misbehaving endpoint
// cannot exhaust local memory, and time the request out instead of
// hanging the watch loop forever.
export const MAX_RESPONSE_BYTES = 2_000_000;
export const DEFAULT_FETCH_TIMEOUT_MS = 15_000;

function validateDecimals(value, symbol) {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new ApiError(`Bad decimals for ${symbol}: ${value}`);
  }
  return value;
}

function validateContractAddress(value, symbol) {
  if (typeof value !== 'string' || !ADDRESS_RE.test(value) || value.toLowerCase() === ZERO_ADDRESS) {
    throw new ApiError(`Bad contract address for ${symbol}`);
  }
  return value;
}

function validateSymbol(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 32 || CONTROL_CHARS.test(value)) {
    throw new ApiError('Token record has a bad symbol');
  }
  return value;
}

async function readJsonBody(res) {
  const declared = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    throw new ApiError('Token list response exceeded the size limit');
  }
  if (typeof res.text === 'function') {
    const text = await res.text();
    if (text.length > MAX_RESPONSE_BYTES) {
      throw new ApiError('Token list response exceeded the size limit');
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new ApiError('Token list response was not valid JSON');
    }
  }
  return res.json();
}

export async function listTokens(fetchImpl = fetch, { timeoutMs = DEFAULT_FETCH_TIMEOUT_MS } = {}) {
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
  let res;
  try {
    res = await fetchImpl(TOKENIZED_STOCKS_API, { signal, headers: { accept: 'application/json' } });
  } catch (err) {
    throw new ApiError(`Token list request failed: ${err?.message || 'network error'}`);
  }
  if (!res.ok) {
    throw new ApiError(`Token list request failed: HTTP ${res.status}`);
  }
  const body = await readJsonBody(res);
  if (!body || !Array.isArray(body.tokens)) {
    throw new ApiError('Token list response has no tokens array');
  }
  for (const token of body.tokens) {
    if (!token || typeof token !== 'object') {
      throw new ApiError('Token list response contains a bad token record');
    }
  }
  return body.tokens;
}

// All tokens matching a ticker query. Matches the symbol itself, or the
// symbol with the trailing "c" suffix added, case-insensitive.
export function matchTokens(tokens, query) {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  return tokens.filter((t) => {
    const symbol = String(t?.symbol || '').toUpperCase();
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
  if (!token || typeof token !== 'object') {
    throw new ApiError('Bad token record');
  }
  const symbol = validateSymbol(token.symbol);
  if (token.nav_price == null || token.nav_price_updated_at == null) {
    throw new ApiError(`No price published for ${symbol}`);
  }
  const price = Number(token.nav_price);
  if (!Number.isFinite(price) || price <= 0) {
    throw new ApiError(`Bad price for ${symbol}: ${token.nav_price}`);
  }
  const updatedAt = Date.parse(token.nav_price_updated_at);
  if (Number.isNaN(updatedAt)) {
    throw new ApiError(`Bad price timestamp for ${symbol}: ${token.nav_price_updated_at}`);
  }
  const ageMs = now - updatedAt;
  if (ageMs < -MAX_FUTURE_SKEW_MS) {
    throw new ApiError(`Price timestamp for ${symbol} is in the future`);
  }
  if (ageMs > maxAgeMs) {
    const minutes = Math.round(ageMs / 60000);
    throw new ApiError(`Price for ${symbol} is stale: ${minutes} minutes old`);
  }
  let multiplier = token.multiplier;
  if (multiplier != null) {
    multiplier = Number(multiplier);
    if (!Number.isFinite(multiplier) || multiplier <= 0) {
      throw new ApiError(`Bad multiplier for ${symbol}`);
    }
  }
  return {
    symbol,
    price,
    updatedAt: new Date(updatedAt).toISOString(),
    ageMs: Math.max(0, ageMs),
    contractAddress: validateContractAddress(token.contract_address, symbol),
    decimals: validateDecimals(token.decimals, symbol),
    multiplier,
  };
}

// Full read: list, resolve, price. One call per poll.
export async function getPrice(ticker, { fetchImpl = fetch, maxAgeMs = DEFAULT_MAX_PRICE_AGE_MS, now = Date.now(), timeoutMs = DEFAULT_FETCH_TIMEOUT_MS } = {}) {
  const tokens = await listTokens(fetchImpl, { timeoutMs });
  const token = findToken(tokens, ticker);
  return readPrice(token, now, maxAgeMs);
}
