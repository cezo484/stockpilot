import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeExactInputSingle, prepareSwap, SwapError } from '../src/swap.js';
import { USDC_BASE, SWAP_ROUTER02_BASE, EXACT_INPUT_SINGLE_SELECTOR } from '../src/config.js';

const NVDA = '0xb20000000000000000000078ee7ce2fE4908108C';
const WALLET = '0x1111111111111111111111111111111111111111';
const NOW = Date.parse('2026-11-19T14:00:00Z');

const BUY_RULE = {
  side: 'buy',
  ticker: 'NVDAc',
  direction: 'below',
  threshold: 200,
  amountUsdc: 50,
  contractAddress: NVDA,
  decimals: 8,
};

const SELL_RULE = { ...BUY_RULE, side: 'sell' };

function decodeCalldata(data) {
  const words = data.slice(10).match(/.{1,64}/g);
  return {
    selector: data.slice(0, 10),
    tokenIn: `0x${words[0].slice(24)}`,
    tokenOut: `0x${words[1].slice(24)}`,
    fee: Number(BigInt(`0x${words[2]}`)),
    recipient: `0x${words[3].slice(24)}`,
    deadline: BigInt(`0x${words[4]}`),
    amountIn: BigInt(`0x${words[5]}`),
    amountOutMinimum: BigInt(`0x${words[6]}`),
    sqrtPriceLimitX96: BigInt(`0x${words[7]}`),
  };
}

test('calldata has the exactInputSingle selector and 8 words', () => {
  const data = encodeExactInputSingle({
    tokenIn: USDC_BASE,
    tokenOut: NVDA,
    fee: 3000,
    recipient: WALLET,
    deadline: 1795096800n,
    amountIn: 50000000n,
    amountOutMinimum: 1n,
  });
  assert.equal(data.slice(0, 10), EXACT_INPUT_SINGLE_SELECTOR);
  assert.equal(data.length, 2 + 8 + 8 * 64);
  const decoded = decodeCalldata(data);
  assert.equal(decoded.tokenIn.toLowerCase(), USDC_BASE.toLowerCase());
  assert.equal(decoded.tokenOut.toLowerCase(), NVDA.toLowerCase());
  assert.equal(decoded.fee, 3000);
  assert.equal(decoded.recipient.toLowerCase(), WALLET.toLowerCase());
  assert.equal(decoded.amountIn, 50000000n);
  assert.equal(decoded.sqrtPriceLimitX96, 0n);
});

test('buy prepares USDC in and stock token out', () => {
  const tx = prepareSwap({ rule: BUY_RULE, price: 150, recipient: WALLET, now: NOW });
  assert.equal(tx.to, SWAP_ROUTER02_BASE);
  assert.equal(tx.chainId, 8453);
  assert.equal(tx.value, '0');
  const decoded = decodeCalldata(tx.data);
  assert.equal(decoded.tokenIn.toLowerCase(), USDC_BASE.toLowerCase());
  assert.equal(decoded.tokenOut.toLowerCase(), NVDA.toLowerCase());
  assert.equal(decoded.amountIn, 50000000n);
  // 50 USDC at $150 buys 1/3 of a token: 33333333 base units (8 decimals)
  // Minus 1 percent slippage: 33333333 * 0.99 floors to 32999999.
  assert.equal(decoded.amountOutMinimum, 32999999n);
  assert.equal(tx.summary.expectedOut, '33333333');
  assert.equal(tx.summary.slippageBps, 100);
});

test('sell prepares stock token in and USDC out', () => {
  const tx = prepareSwap({ rule: SELL_RULE, price: 150, recipient: WALLET, now: NOW });
  const decoded = decodeCalldata(tx.data);
  assert.equal(decoded.tokenIn.toLowerCase(), NVDA.toLowerCase());
  assert.equal(decoded.tokenOut.toLowerCase(), USDC_BASE.toLowerCase());
  assert.equal(decoded.amountIn, 33333333n);
  // 1/3 token at $150 is ~$50 of USDC, minus 1 percent slippage
  assert.equal(decoded.amountOutMinimum, 49499999n);
});

test('deadline is 20 minutes after now by default', () => {
  const tx = prepareSwap({ rule: BUY_RULE, price: 150, recipient: WALLET, now: NOW });
  const decoded = decodeCalldata(tx.data);
  assert.equal(decoded.deadline, BigInt(Math.floor(NOW / 1000) + 1200));
  assert.equal(tx.summary.deadline, '2026-11-19T14:20:00.000Z');
});

test('slippage of zero leaves the full expected output', () => {
  const tx = prepareSwap({ rule: BUY_RULE, price: 150, recipient: WALLET, slippageBps: 0, now: NOW });
  const decoded = decodeCalldata(tx.data);
  assert.equal(decoded.amountOutMinimum, 33333333n);
});

test('an unsupported fee tier is rejected', () => {
  assert.throws(
    () => prepareSwap({ rule: BUY_RULE, price: 150, recipient: WALLET, fee: 777, now: NOW }),
    SwapError,
  );
});

test('a missing recipient is rejected', () => {
  assert.throws(() => prepareSwap({ rule: BUY_RULE, price: 150, recipient: '', now: NOW }), SwapError);
  assert.throws(() => prepareSwap({ rule: BUY_RULE, price: 150, recipient: 'not-an-address', now: NOW }), SwapError);
});

test('a bad price is rejected', () => {
  assert.throws(() => prepareSwap({ rule: BUY_RULE, price: 0, recipient: WALLET, now: NOW }), SwapError);
  assert.throws(() => prepareSwap({ rule: BUY_RULE, price: -5, recipient: WALLET, now: NOW }), SwapError);
});

test('a zero amount is rejected', () => {
  assert.throws(
    () => prepareSwap({ rule: { ...BUY_RULE, amountUsdc: 0 }, price: 150, recipient: WALLET, now: NOW }),
    SwapError,
  );
});

test('a tiny amount that rounds to zero output is rejected', () => {
  assert.throws(
    () => prepareSwap({ rule: { ...BUY_RULE, amountUsdc: 0.000001 }, price: 150, recipient: WALLET, now: NOW }),
    SwapError,
  );
});

test('fractional and non-numeric slippage is rejected', () => {
  assert.throws(
    () => prepareSwap({ rule: BUY_RULE, price: 150, recipient: WALLET, slippageBps: 100.5, now: NOW }),
    SwapError,
  );
  assert.throws(
    () => prepareSwap({ rule: BUY_RULE, price: 150, recipient: WALLET, slippageBps: NaN, now: NOW }),
    SwapError,
  );
});

test('bad token decimals are rejected', () => {
  assert.throws(
    () => prepareSwap({ rule: { ...BUY_RULE, decimals: 100000 }, price: 150, recipient: WALLET, now: NOW }),
    SwapError,
  );
  assert.throws(
    () => prepareSwap({ rule: { ...BUY_RULE, decimals: undefined }, price: 150, recipient: WALLET, now: NOW }),
    SwapError,
  );
});

test('the zero address recipient is rejected outside demo mode', () => {
  assert.throws(
    () => prepareSwap({ rule: BUY_RULE, price: 150, recipient: '0x0000000000000000000000000000000000000000', now: NOW }),
    SwapError,
  );
});

test('a bad slippage is rejected', () => {
  assert.throws(
    () => prepareSwap({ rule: BUY_RULE, price: 150, recipient: WALLET, slippageBps: 10001, now: NOW }),
    SwapError,
  );
});
