# StockPilot security notes

## What StockPilot never does

- It never signs a transaction.
- It never sends a transaction.
- It never holds or requests a private key or seed phrase.
- It never stores the wallet address passed with `--wallet`.
- It never gives a buy or sell recommendation.

## Checks in code

- Instructions with a missing side, ticker, amount or threshold stop with
  an error instead of a guess.
- Ambiguous tickers stop with an error.
- Prices with no published NAV, a bad timestamp, a bad value or an age
  over 6 hours are refused. Timestamps far in the future, bad contract
  addresses and bad token decimals are refused too. API reads time out
  and the response body is size-capped.
- A triggered rule cannot fire twice.
- Swap preparation rejects bad fee tiers, bad prices, zero amounts,
  missing or zero-address recipients, non-integer slippage and amounts
  that round to zero output. Watch flags (interval, max polls, fee,
  slippage) are range-checked before polling starts.
- Risk checks flag stale prices, close thresholds, large planned amounts
  and concentrated portfolios.

## Limits

- StockPilot does not check Uniswap pool liquidity before preparing
  calldata. A prepared swap can revert if the pool does not exist or is
  too thin at the chosen fee tier.
- NAV is a reference price. The live pool price can differ.
- Tokenized stocks are available only outside the United States and give
  economic exposure only. They do not give voting rights or shareholder
  status.
