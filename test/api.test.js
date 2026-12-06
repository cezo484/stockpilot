import test from 'node:test';
import assert from 'node:assert/strict';
import { listTokens, findToken, matchTokens, readPrice, getPrice, ApiError } from '../src/api.js';

const NOW = Date.parse('2026-11-19T14:00:00Z');

const NVDA = {
  symbol: 'NVDAc',
  contract_address: '0xb20000000000000000000078ee7ce2fE4908108C',
  decimals: 8,
  multiplier: 1.0005379395763694,
  nav_price: 152.85218102,
  nav_price_updated_at: '2026-11-19T13:34:00Z',
};

const NO_PRICE = {
  symbol: 'APPc',
  contract_address: '0xb20000000000000000000006f910a0e7BBD3c168',
  decimals: 8,
  multiplier: 1,
};

function stubFetch(body, status = 200) {
  return async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
}

test('listTokens returns the token array', async () => {
  const tokens = await listTokens(stubFetch({ tokens: [NVDA, NO_PRICE] }));
  assert.equal(tokens.length, 2);
  assert.equal(tokens[0].symbol, 'NVDAc');
});

test('listTokens rejects a bad response', async () => {
  await assert.rejects(listTokens(stubFetch({})), ApiError);
  await assert.rejects(listTokens(stubFetch({ error: 'x' }, 500)), ApiError);
});

test('findToken resolves the plain ticker to the c-suffixed symbol', () => {
  assert.equal(findToken([NVDA], 'NVDA').symbol, 'NVDAc');
  assert.equal(findToken([NVDA], 'nvdac').symbol, 'NVDAc');
  assert.equal(findToken([NVDA], 'NVDAc').symbol, 'NVDAc');
});

test('findToken rejects an unknown ticker', () => {
  assert.throws(() => findToken([NVDA], 'ZZZZ'), ApiError);
  assert.throws(() => findToken([NVDA], 'ZZZZ'), /Unknown ticker/);
});

test('matchTokens returns every match', () => {
  const twins = [
    { symbol: 'AB' },
    { symbol: 'ABc' },
  ];
  assert.equal(matchTokens(twins, 'AB').length, 2);
  assert.equal(matchTokens(twins, 'ZZ').length, 0);
});

test('readPrice returns the NAV price with its age', () => {
  const reading = readPrice(NVDA, NOW);
  assert.equal(reading.symbol, 'NVDAc');
  assert.equal(reading.price, 152.85218102);
  assert.equal(reading.updatedAt, '2026-11-19T13:34:00.000Z');
  assert.equal(reading.ageMs, 26 * 60 * 1000);
  assert.equal(reading.decimals, 8);
});

test('readPrice refuses a token with no published price', () => {
  assert.throws(() => readPrice(NO_PRICE, NOW), ApiError);
  assert.throws(() => readPrice(NO_PRICE, NOW), /No price published/);
});

test('readPrice refuses a stale price', () => {
  const old = { ...NVDA, nav_price_updated_at: '2026-11-19T06:00:00Z' };
  assert.throws(() => readPrice(old, NOW), ApiError);
  assert.throws(() => readPrice(old, NOW), /stale/);
});

test('readPrice accepts a price just inside the age bound', () => {
  const edge = { ...NVDA, nav_price_updated_at: '2026-11-19T08:01:00Z' };
  const reading = readPrice(edge, NOW, 6 * 60 * 60 * 1000);
  assert.equal(reading.price, 152.85218102);
});

test('readPrice refuses a bad price value', () => {
  assert.throws(() => readPrice({ ...NVDA, nav_price: 0 }, NOW), ApiError);
  assert.throws(() => readPrice({ ...NVDA, nav_price: 'nope' }, NOW), ApiError);
});

test('readPrice refuses a bad timestamp', () => {
  assert.throws(() => readPrice({ ...NVDA, nav_price_updated_at: 'not a date' }, NOW), ApiError);
});

test('getPrice wires list, resolve, and read together', async () => {
  const reading = await getPrice('NVDA', {
    fetchImpl: stubFetch({ tokens: [NVDA, NO_PRICE] }),
    now: NOW,
  });
  assert.equal(reading.symbol, 'NVDAc');
  assert.equal(reading.price, 152.85218102);
});

test('readPrice refuses a timestamp far in the future', () => {
  assert.throws(() => readPrice({ ...NVDA, nav_price_updated_at: '2026-11-20T14:00:00Z' }, NOW), ApiError);
});

test('readPrice refuses bad decimals and bad contract address', () => {
  assert.throws(() => readPrice({ ...NVDA, decimals: 100000 }, NOW), ApiError);
  assert.throws(() => readPrice({ ...NVDA, decimals: 1.5 }, NOW), ApiError);
  assert.throws(() => readPrice({ ...NVDA, contract_address: 'not-an-address' }, NOW), ApiError);
  assert.throws(() => readPrice({ ...NVDA, contract_address: '0x0000000000000000000000000000000000000000' }, NOW), ApiError);
});

test('listTokens refuses an oversized response', async () => {
  const big = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => '999999999' },
    text: async () => '{}',
    json: async () => ({}),
  });
  await assert.rejects(listTokens(big), ApiError);
});

test('getPrice errors when the token has no price', async () => {
  await assert.rejects(
    getPrice('APP', { fetchImpl: stubFetch({ tokens: [NVDA, NO_PRICE] }), now: NOW }),
    /No price published/,
  );
});
