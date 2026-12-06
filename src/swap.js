// Builds the Uniswap V3 swap calldata for a fired rule. This module
// only prepares a transaction object. It never sends anything, never
// signs, and holds no keys. The user reviews the prepared transaction
// and approves it from their own wallet.
//
// Buy: USDC in, stock token out.
// Sell: stock token in, USDC out.
//
// Amounts use integer math throughout. The NAV price is already the
// price of one token, so no multiplier adjustment is needed here.
import {
  BASE_CHAIN_ID,
  USDC_BASE,
  SWAP_ROUTER02_BASE,
  EXACT_INPUT_SINGLE_SELECTOR,
  POOL_FEES,
  DEFAULT_POOL_FEE,
  DEFAULT_SLIPPAGE_BPS,
  TX_DEADLINE_SECONDS,
} from './config.js';

export class SwapError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SwapError';
  }
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

function wordUint(value) {
  let asBigInt;
  try {
    asBigInt = BigInt(value);
  } catch {
    throw new SwapError(`Value is not an integer: ${value}`);
  }
  if (asBigInt < 0n) throw new SwapError('Value cannot be negative');
  const hex = asBigInt.toString(16);
  if (hex.length > 64) throw new SwapError('Value does not fit in 32 bytes');
  return hex.padStart(64, '0');
}

function validateDecimals(decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new SwapError(`Bad token decimals: ${decimals}`);
  }
  return decimals;
}

function wordAddress(address) {
  if (!ADDRESS_RE.test(address)) throw new SwapError(`Bad address: ${address}`);
  return address.slice(2).toLowerCase().padStart(64, '0');
}

// exactInputSingle((address tokenIn, address tokenOut, uint24 fee,
// address recipient, uint256 deadline, uint256 amountIn,
// uint256 amountOutMinimum, uint160 sqrtPriceLimitX96))
export function encodeExactInputSingle({
  tokenIn,
  tokenOut,
  fee,
  recipient,
  deadline,
  amountIn,
  amountOutMinimum,
  sqrtPriceLimitX96 = 0n,
}) {
  if (!POOL_FEES.includes(fee)) {
    throw new SwapError(`Unsupported pool fee ${fee}. Use one of: ${POOL_FEES.join(', ')}`);
  }
  let amountInBigInt;
  let amountOutMinimumBigInt;
  try {
    amountInBigInt = BigInt(amountIn);
    amountOutMinimumBigInt = BigInt(amountOutMinimum);
  } catch {
    throw new SwapError('Swap amounts must be integers');
  }
  if (amountInBigInt <= 0n) throw new SwapError('amountIn must be above zero');
  if (amountOutMinimumBigInt < 0n) throw new SwapError('amountOutMinimum cannot be negative');
  return (
    EXACT_INPUT_SINGLE_SELECTOR
    + wordAddress(tokenIn)
    + wordAddress(tokenOut)
    + wordUint(fee)
    + wordAddress(recipient)
    + wordUint(deadline)
    + wordUint(amountIn)
    + wordUint(amountOutMinimum)
    + wordUint(sqrtPriceLimitX96)
  );
}

// Price as an integer with 8 decimals, so the math stays exact.
function priceScaled8(price) {
  if (!Number.isFinite(price) || price <= 0) {
    throw new SwapError(`Bad price for swap math: ${price}`);
  }
  const scaled = Math.round(price * 1e8);
  if (!Number.isFinite(scaled) || scaled <= 0) {
    throw new SwapError(`Bad price for swap math: ${price}`);
  }
  return BigInt(scaled);
}

// USDC amount as base units (USDC has 6 decimals).
function usdcBaseUnits(amountUsdc) {
  if (!Number.isFinite(amountUsdc) || amountUsdc <= 0) {
    throw new SwapError(`Bad USDC amount: ${amountUsdc}`);
  }
  const units = Math.round(amountUsdc * 1e6);
  if (!Number.isSafeInteger(units) || units <= 0) {
    throw new SwapError(`Bad USDC amount: ${amountUsdc}`);
  }
  return BigInt(units);
}

// Token base units for a USDC value at a price: value / price, in the
// token's own decimals.
function tokenUnitsForUsdc(amountUsdc, price, decimals) {
  const scaled = priceScaled8(price);
  const usdc = usdcBaseUnits(amountUsdc);
  return (usdc * 10n ** BigInt(validateDecimals(decimals)) * 100n) / scaled;
}

// USDC base units for a token amount at a price.
function usdcForTokenUnits(tokenUnits, price, decimals) {
  const scaled = priceScaled8(price);
  return (tokenUnits * scaled) / (10n ** BigInt(validateDecimals(decimals)) * 100n);
}

function applySlippage(expectedOut, slippageBps) {
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 10000) {
    throw new SwapError(`Bad slippage ${slippageBps} bps`);
  }
  return (expectedOut * BigInt(10000 - slippageBps)) / 10000n;
}

// Build the prepared transaction for a fired rule. `recipient` is the
// user's own wallet address, passed at run time, never stored.
export function prepareSwap({
  rule,
  price,
  recipient,
  fee = DEFAULT_POOL_FEE,
  slippageBps = DEFAULT_SLIPPAGE_BPS,
  deadlineSeconds = TX_DEADLINE_SECONDS,
  now = Date.now(),
  allowZeroRecipient = false,
}) {
  if (typeof recipient !== 'string' || !ADDRESS_RE.test(recipient)) {
    throw new SwapError('A recipient wallet address is required to prepare the swap');
  }
  if (!allowZeroRecipient && recipient.toLowerCase() === ZERO_ADDRESS) {
    throw new SwapError('The recipient cannot be the zero address');
  }
  if (!rule || typeof rule.contractAddress !== 'string' || !ADDRESS_RE.test(rule.contractAddress)) {
    throw new SwapError(`Rule has no valid token address for ${rule?.ticker}`);
  }
  if (rule.contractAddress.toLowerCase() === ZERO_ADDRESS) {
    throw new SwapError(`Rule has no valid token address for ${rule.ticker}`);
  }
  if (rule.contractAddress.toLowerCase() === USDC_BASE.toLowerCase()) {
    throw new SwapError('Token address cannot be the USDC contract itself');
  }
  if (rule.side !== 'buy' && rule.side !== 'sell') {
    throw new SwapError(`Bad rule side: ${rule.side}`);
  }
  validateDecimals(rule.decimals);
  if (!Number.isInteger(deadlineSeconds) || deadlineSeconds <= 0 || deadlineSeconds > 7 * 24 * 60 * 60) {
    throw new SwapError(`Bad deadline: ${deadlineSeconds}`);
  }
  if (!Number.isFinite(now)) {
    throw new SwapError(`Bad time for swap deadline: ${now}`);
  }

  const deadline = Math.floor(now / 1000) + deadlineSeconds;
  let tokenIn;
  let tokenOut;
  let amountIn;
  let expectedOut;

  if (rule.side === 'buy') {
    tokenIn = USDC_BASE;
    tokenOut = rule.contractAddress;
    amountIn = usdcBaseUnits(rule.amountUsdc);
    expectedOut = tokenUnitsForUsdc(rule.amountUsdc, price, rule.decimals);
  } else {
    tokenIn = rule.contractAddress;
    tokenOut = USDC_BASE;
    amountIn = tokenUnitsForUsdc(rule.amountUsdc, price, rule.decimals);
    expectedOut = usdcForTokenUnits(amountIn, price, rule.decimals);
  }

  if (expectedOut <= 0n) {
    throw new SwapError('Expected output rounds to zero. Raise the amount.');
  }
  const amountOutMinimum = applySlippage(expectedOut, slippageBps);

  const data = encodeExactInputSingle({
    tokenIn,
    tokenOut,
    fee,
    recipient,
    deadline,
    amountIn,
    amountOutMinimum,
  });

  return {
    to: SWAP_ROUTER02_BASE,
    chainId: BASE_CHAIN_ID,
    value: '0',
    data,
    summary: {
      side: rule.side,
      ticker: rule.ticker,
      tokenIn,
      tokenOut,
      fee,
      price,
      amountIn: amountIn.toString(),
      expectedOut: expectedOut.toString(),
      amountOutMinimum: amountOutMinimum.toString(),
      slippageBps,
      recipient,
      deadline: new Date(deadline * 1000).toISOString(),
    },
  };
}
