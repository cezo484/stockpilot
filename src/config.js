// Shared constants. All addresses below are public protocol contracts
// on Base, verified against a live Base RPC on 19 Nov 2026. No wallet
// address belongs in this file; the user's wallet is passed at run time
// with --wallet and is never stored.

// Coinbase Tokenized Stocks API. Read-only, no key needed.
// Docs: https://docs.base.org/sdks/tokenized-stocks/overview
export const TOKENIZED_STOCKS_API = 'https://api.coinbase.com/v1/tokenized-stocks';

export const BASE_CHAIN_ID = 8453;

// Native USDC on Base (Circle). Verified: contract code present.
export const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

// Uniswap V3 SwapRouter02 on Base. Verified: contract code present.
export const SWAP_ROUTER02_BASE = '0x2626664c2603336E57B271c5C0b26F421741e481';

// exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))
export const EXACT_INPUT_SINGLE_SELECTOR = '0x414bf389';

// Uniswap V3 fee tiers in hundredths of a basis point.
export const POOL_FEES = [100, 500, 3000, 10000];
export const DEFAULT_POOL_FEE = 3000;

// Slippage guard for the prepared swap, in basis points. 100 = 1 percent.
export const DEFAULT_SLIPPAGE_BPS = 100;

// NAV prices update while the market is open and go quiet after close.
// A price older than this is refused instead of acted on.
export const DEFAULT_MAX_PRICE_AGE_MS = 6 * 60 * 60 * 1000;

// How often the watcher polls the API, in milliseconds.
export const DEFAULT_POLL_INTERVAL_MS = 60 * 1000;

// How long the prepared swap stays valid, in seconds.
export const TX_DEADLINE_SECONDS = 20 * 60;
