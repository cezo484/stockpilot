// Demo mode: the full loop against a seeded fake price feed, so the
// trigger and the prepared swap can be shown without waiting for a
// real price move. Deterministic: the same seed always gives the same
// walk, so the demo is repeatable.
//
// The demo recipient is the zero address. It stands in for the user's
// wallet; a real run passes a wallet with --wallet.
import { parseWithTokenList } from './parse.js';
import { createRule, describe } from './rules.js';
import { prepareSwap } from './swap.js';
import { runWatch } from './loop.js';

export const DEMO_TOKENS = [
  {
    symbol: 'NVDAc',
    name: 'NVIDIA Corporation',
    contract_address: '0xb20000000000000000000078ee7ce2fE4908108C',
    decimals: 8,
    multiplier: 1,
  },
  {
    symbol: 'TSLAc',
    name: 'Tesla, Inc.',
    contract_address: '0xb2000000000000000000001e800a7f5189430cD0',
    decimals: 8,
    multiplier: 1,
  },
];

export const DEMO_INSTRUCTION = 'buy $50 of NVDA if it drops below $200';

// Small seeded PRNG. Deterministic output for a fixed seed.
export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A price feed that starts above the threshold and walks down past it.
// Each call returns one reading; the walk drifts down with jitter.
export function makeFakeFeed({ start = 210, drift = -2.5, jitter = 1.5, seed = 42, token = DEMO_TOKENS[0] } = {}) {
  const rand = mulberry32(seed);
  let price = start;
  return () => {
    const current = Math.round(price * 100) / 100;
    price += drift + (rand() - 0.5) * 2 * jitter;
    return {
      symbol: token.symbol,
      price: current,
      updatedAt: new Date().toISOString(),
      ageMs: 0,
      contractAddress: token.contract_address,
      decimals: token.decimals,
      multiplier: token.multiplier,
    };
  };
}

export async function runDemo({ instruction = DEMO_INSTRUCTION, log = console.log } = {}) {
  const parsed = parseWithTokenList(instruction, DEMO_TOKENS);
  const rule = createRule(parsed);
  log(`Rule: ${describe(rule)}`);
  log('Feed: demo prices, starting at $210 and walking down.');
  log('');

  const feed = makeFakeFeed();
  let prepared = null;

  const result = await runWatch({
    rule,
    getPrice: async () => feed(),
    intervalMs: 400,
    maxPolls: 30,
    onPoll: ({ poll, reading, fired }) => {
      if (reading) log(`Poll ${poll}: ${reading.symbol} $${reading.price}${fired ? '  TRIGGERED' : ''}`);
    },
    onTrigger: async (firedRule, reading) => {
      prepared = prepareSwap({
        rule: firedRule,
        price: reading.price,
        recipient: '0x0000000000000000000000000000000000000000',
        allowZeroRecipient: true,
      });
    },
  });

  log('');
  if (result.triggered) {
    log(`Triggered at $${rule.triggerPrice}. Prepared transaction (not sent):`);
    log(JSON.stringify(prepared, null, 2));
    log('');
    log('Note: the recipient above is the zero address, a demo placeholder.');
    log('A real run passes your wallet with --wallet and you approve the swap yourself.');
  } else {
    log('Demo ended without a trigger.');
  }
  return { result, prepared };
}
