// Turns a plain-language instruction into a rule.
//
// English: "buy $50 of NVDA if it drops below $200"
// Turkish: "NVDA 200 dolarin altina duserse 50 USDC'lik al"
//
// The parser looks for four things: a side (buy or sell), a ticker, a
// direction (below or above) with a threshold price, and an amount in
// USDC. Anything missing or unclear is an error with a plain message;
// the parser never guesses.
//
// Ticker resolution is injected (resolveTicker returns an array of
// matching tokens) so the parser stays testable without the network.
import { matchTokens } from './api.js';

export class ParseError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ParseError';
  }
}

const BUY_WORDS = ['buy', 'al', 'alım', 'alim'];
const SELL_WORDS = ['sell', 'sat', 'satış', 'satis'];
const BELOW_WORDS = ['below', 'under', 'altına', 'altina', 'altında', 'altinda', 'düşerse', 'duserse', 'düşünce', 'dusunce'];
const ABOVE_WORDS = ['above', 'over', 'üstüne', 'ustune', 'üstünde', 'ustunde', 'üzerine', 'uzerine', 'çıkarsa', 'cikarsa', 'yükselirse', 'yukselirse'];

// Words that look like tickers but are not.
const STOPWORDS = new Set([
  'buy', 'sell', 'if', 'it', 'of', 'the', 'a', 'an', 'when', 'drops', 'drop',
  'falls', 'fall', 'goes', 'go', 'rises', 'rise', 'below', 'above', 'under',
  'over', 'usdc', 'usd', 'dolar', 'dolarlik', 'dolarlık', 'al', 'sat',
  'alım', 'alim', 'satış', 'satis', 'düşerse', 'duserse', 'çıkarsa',
  'cikarsa', 'altına', 'altina', 'üstüne', 'ustune', 'altında', 'altinda',
  'üstünde', 'ustunde', 'ise', 'kadar', 've', 'veya', 'fiyat', 'price',
  'for', 'to', 'at', 'than', 'then', 'per', 'each', 'worth', 'değerinde',
  'degerinde', 'olursa', 'olunca',
]);

// Word search with unicode-aware boundaries, so Turkish words match.
function findWord(text, words) {
  for (const word of words) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<=^|[^\\p{L}])${escaped}(?=[^\\p{L}]|$)`, 'iu');
    const m = re.exec(text);
    if (m) return { word, index: m.index };
  }
  return null;
}

// Numbers, with thousands separators handled: 1,000.50 -> 1000.5
function findNumbers(text) {
  const re = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    out.push({ value: parseFloat(m[0].replace(/,/g, '')), index: m.index, end: m.index + m[0].length });
  }
  return out;
}

// Is this number an amount of money? It has a currency marker right
// before it ($50) or right after it (50 USDC, 50 dolar, 50 dolarlik).
function hasCurrencyMarker(text, num) {
  const before = text.slice(Math.max(0, num.index - 2), num.index);
  if (before.includes('$')) return true;
  const after = text.slice(num.end, num.end + 12);
  return /^\s*(\$|usdc|usd|dolar)/i.test(after);
}

// Candidate ticker words: 1 to 6 letters, optionally with a dotted
// suffix (BRK.B). Stopwords are dropped.
function tickerCandidates(text) {
  const re = /[A-Za-z]{1,6}(\.[A-Za-z]{1,2})?/g;
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const word = m[0];
    if (STOPWORDS.has(word.toLowerCase())) continue;
    if (!out.includes(word)) out.push(word);
  }
  return out;
}

function resolveTickerDefault(tokens) {
  return (candidate) => matchTokens(tokens, candidate);
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const MAX_INSTRUCTION_LENGTH = 500;

export function parseInstruction(instruction, resolveTicker) {
  if (typeof instruction !== 'string' || instruction.trim() === '') {
    throw new ParseError('Empty instruction. Say what to do, for example: buy $50 of NVDA if it drops below $200');
  }
  if (instruction.length > MAX_INSTRUCTION_LENGTH) {
    throw new ParseError('Instruction is too long. Keep it to one short sentence.');
  }
  const text = instruction.trim();

  const buy = findWord(text, BUY_WORDS);
  const sell = findWord(text, SELL_WORDS);
  if (buy && sell) {
    throw new ParseError('The instruction says both buy and sell. Pick one.');
  }
  if (!buy && !sell) {
    throw new ParseError('No buy or sell in the instruction. Start with buy or sell.');
  }
  const side = buy ? 'buy' : 'sell';

  const below = findWord(text, BELOW_WORDS);
  const above = findWord(text, ABOVE_WORDS);
  if (below && above) {
    throw new ParseError('The instruction says both below and above. Pick one condition.');
  }
  if (!below && !above) {
    throw new ParseError('No price condition in the instruction. Add below or above with a price.');
  }
  const direction = below ? 'below' : 'above';
  const directionIndex = (below || above).index;

  const numbers = findNumbers(text);
  if (numbers.length === 0) {
    throw new ParseError('No numbers in the instruction. Add an amount and a threshold price.');
  }

  // The threshold is the number closest to the direction word.
  let threshold = numbers[0];
  let bestDistance = Math.abs(numbers[0].index - directionIndex);
  for (const num of numbers.slice(1)) {
    const distance = Math.abs(num.index - directionIndex);
    if (distance < bestDistance) {
      bestDistance = distance;
      threshold = num;
    }
  }

  // The amount is a different number with a currency marker.
  const amount = numbers.find((num) => num !== threshold && hasCurrencyMarker(text, num));
  if (!amount) {
    throw new ParseError('No amount in the instruction. Say how much, for example $50 or 50 USDC.');
  }
  if (amount.value <= 0 || threshold.value <= 0) {
    throw new ParseError('Amount and threshold must be above zero.');
  }

  const candidates = tickerCandidates(text);
  const resolved = new Map();
  for (const candidate of candidates) {
    for (const token of resolveTicker(candidate)) {
      resolved.set(token.symbol, token);
    }
  }
  if (resolved.size === 0) {
    const guess = candidates.find((c) => /^[A-Z]{2,}/.test(c)) || candidates[0];
    throw new ParseError(
      guess
        ? `Unknown ticker "${guess}". Check the ticker spelling.`
        : 'No ticker in the instruction. Name the stock, for example NVDA.',
    );
  }
  if (resolved.size > 1) {
    const names = [...resolved.keys()].join(', ');
    throw new ParseError(`Ticker is ambiguous, it matches more than one token: ${names}`);
  }
  const [token] = [...resolved.values()];
  if (typeof token.contract_address !== 'string' || !ADDRESS_RE.test(token.contract_address)) {
    throw new ParseError(`Token ${token.symbol} has no valid contract address`);
  }
  if (!Number.isInteger(token.decimals) || token.decimals < 0 || token.decimals > 255) {
    throw new ParseError(`Token ${token.symbol} has bad decimals`);
  }

  return {
    side,
    ticker: token.symbol,
    direction,
    threshold: threshold.value,
    amountUsdc: amount.value,
    contractAddress: token.contract_address,
    decimals: token.decimals,
  };
}

// Convenience wrapper when the caller already has the token list.
export function parseWithTokenList(instruction, tokens) {
  return parseInstruction(instruction, resolveTickerDefault(tokens));
}
