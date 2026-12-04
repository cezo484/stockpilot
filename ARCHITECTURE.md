# StockPilot architecture

StockPilot is a local Node.js agent for Base tokenized stocks. It has no
backend, no account system and no stored wallet data.

## Flow

1. `src/parse.js` turns a plain English or Turkish instruction into one
   rule: side, ticker, direction, threshold and USDC amount.
2. `src/api.js` reads the Coinbase Tokenized Stocks API. It refuses
   missing prices, bad timestamps and prices older than 6 hours.
3. `src/rules.js` evaluates the trigger. A rule fires once.
4. `src/risk.js` checks price freshness, threshold distance, planned
   amount and portfolio concentration. Its output is alert and review
   only.
5. `src/swap.js` builds Uniswap V3 `exactInputSingle` calldata for Base.
   It prints the prepared transaction. It never signs or sends it.
6. `src/loop.js` polls until the rule fires or the poll limit ends.
7. `src/demo.js` runs the same loop on a seeded fake feed for a repeatable
   demo with no network and no wallet.

## Safety boundary

- No private key is read, stored or requested.
- The wallet address is passed at run time for the swap recipient and is
  not stored.
- The demo uses the zero address as a placeholder recipient.
- NAV is treated as a reference price, not a trade price.
- The product prepares and alerts. The user reviews and approves from
  their own wallet.
