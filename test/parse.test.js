import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInstruction, parseWithTokenList, ParseError } from '../src/parse.js';

const TOKENS = [
  { symbol: 'NVDAc', contract_address: '0xb20000000000000000000078ee7ce2fE4908108C', decimals: 8 },
  { symbol: 'TSLAc', contract_address: '0xb2000000000000000000001e800a7f5189430cD0', decimals: 8 },
  { symbol: 'BRK.Bc', contract_address: '0xb20000000000000000000000000000000000abcd', decimals: 8 },
];

const parse = (text) => parseWithTokenList(text, TOKENS);

test('english buy below', () => {
  const rule = parse('buy $50 of NVDA if it drops below $200');
  assert.equal(rule.side, 'buy');
  assert.equal(rule.ticker, 'NVDAc');
  assert.equal(rule.direction, 'below');
  assert.equal(rule.threshold, 200);
  assert.equal(rule.amountUsdc, 50);
});

test('english sell above', () => {
  const rule = parse('sell $100 of TSLA if it goes above 300');
  assert.equal(rule.side, 'sell');
  assert.equal(rule.ticker, 'TSLAc');
  assert.equal(rule.direction, 'above');
  assert.equal(rule.threshold, 300);
  assert.equal(rule.amountUsdc, 100);
});

test('short form without if', () => {
  const rule = parse('buy 50 USDC of NVDA below 200');
  assert.equal(rule.side, 'buy');
  assert.equal(rule.threshold, 200);
  assert.equal(rule.amountUsdc, 50);
});

test('turkish buy below', () => {
  const rule = parse("NVDA 200 doların altına düşerse 50 USDC'lik al");
  assert.equal(rule.side, 'buy');
  assert.equal(rule.ticker, 'NVDAc');
  assert.equal(rule.direction, 'below');
  assert.equal(rule.threshold, 200);
  assert.equal(rule.amountUsdc, 50);
});

test('turkish sell above', () => {
  const rule = parse('NVDA 300 doların üstüne çıkarsa 100 dolarlık sat');
  assert.equal(rule.side, 'sell');
  assert.equal(rule.direction, 'above');
  assert.equal(rule.threshold, 300);
  assert.equal(rule.amountUsdc, 100);
});

test('ticker with c suffix and lowercase input', () => {
  const rule = parse('buy $25 of nvdac below $150');
  assert.equal(rule.ticker, 'NVDAc');
});

test('ticker with a dot', () => {
  const rule = parse('buy $10 of BRK.B below $400');
  assert.equal(rule.ticker, 'BRK.Bc');
});

test('amount with thousands separator and decimal threshold', () => {
  const rule = parse('buy $1,000 of NVDA below $199.50');
  assert.equal(rule.amountUsdc, 1000);
  assert.equal(rule.threshold, 199.5);
});

test('same number for amount and threshold', () => {
  const rule = parse('buy $200 of NVDA below $200');
  assert.equal(rule.amountUsdc, 200);
  assert.equal(rule.threshold, 200);
});

test('missing amount errors', () => {
  assert.throws(() => parse('buy NVDA below 200'), ParseError);
  assert.throws(() => parse('buy NVDA below 200'), /amount/i);
});

test('missing threshold errors', () => {
  assert.throws(() => parse('buy $50 of NVDA'), ParseError);
  assert.throws(() => parse('buy $50 of NVDA'), /condition/i);
});

test('missing side errors', () => {
  assert.throws(() => parse('$50 of NVDA below $200'), ParseError);
  assert.throws(() => parse('$50 of NVDA below $200'), /buy or sell/i);
});

test('unknown ticker errors', () => {
  assert.throws(() => parse('buy $50 of ZZZZ below $200'), ParseError);
  assert.throws(() => parse('buy $50 of ZZZZ below $200'), /Unknown ticker "ZZZZ"/);
});

test('no ticker errors', () => {
  assert.throws(() => parse('buy $50 below $200'), ParseError);
});

test('ambiguous ticker errors', () => {
  const twins = [
    { symbol: 'AB', contract_address: '0x0000000000000000000000000000000000000001', decimals: 8 },
    { symbol: 'ABc', contract_address: '0x0000000000000000000000000000000000000002', decimals: 8 },
  ];
  assert.throws(() => parseWithTokenList('buy $50 of AB below $200', twins), ParseError);
  assert.throws(() => parseWithTokenList('buy $50 of AB below $200', twins), /ambiguous/i);
});

test('two tickers in one instruction errors', () => {
  assert.throws(() => parse('buy $50 of NVDA and TSLA below $200'), ParseError);
});

test('both buy and sell errors', () => {
  assert.throws(() => parse('buy $50 and sell $50 of NVDA below $200'), ParseError);
});

test('both below and above errors', () => {
  assert.throws(() => parse('buy $50 of NVDA below $200 above $100'), ParseError);
});

test('empty instruction errors', () => {
  assert.throws(() => parse(''), ParseError);
  assert.throws(() => parse('   '), ParseError);
});

test('zero amount errors', () => {
  assert.throws(() => parse('buy $0 of NVDA below $200'), ParseError);
});
