# StockPilot

StockPilot is a research, alert and preparation agent for tokenized
stocks on Base. It watches the price of a tokenized stock and, when a
condition you set is met, prepares a swap for you to approve. It does
not trade for you. You write the order in plain words:

    buy $50 of NVDA if it drops below $200

The program polls the Coinbase Tokenized Stocks API for the NAV price.
When the price crosses your threshold, it builds a Uniswap V3 swap
(USDC in, stock token out, or the reverse) and prints the transaction.
You review it and approve it from your own wallet.

StockPilot never signs a transaction and never holds a private key.
Funds stay in your wallet until you approve the swap yourself.

## How it works

1. Parse. The instruction is read for four things: buy or sell, the
   ticker, the direction (below or above) with a threshold price, and
   the amount in USDC. Anything unclear stops with an error instead of
   a guess.
2. Watch. The NAV price is polled from the Tokenized Stocks API. A
   price older than 6 hours is refused. A token with no published
   price cannot be watched.
3. Trigger. The rule fires once, the first time the price crosses the
   threshold. It never fires twice.
4. Prepare. The swap calldata is built for Uniswap V3 SwapRouter02 on
   Base with a 1 percent slippage guard and a 20 minute deadline. The
   prepared transaction is printed, not sent.

Instructions work in English and Turkish. Tickers resolve against the
live token list, so NVDA finds NVDAc.

## Quick start

Node 18 or newer. No dependencies, no build step.

    npm test          # run the test suite
    npm run demo      # run the loop on a fake price feed
    node src/cli.js price NVDA

## Commands

    node src/cli.js price <ticker>
      Show the current NAV price.

    node src/cli.js parse "<instruction>"
      Parse an instruction and show the rule it makes.

    node src/cli.js demo
      Run the full loop on a seeded fake feed. The demo starts at $210,
      walks down past the $200 threshold, triggers, and prints the
      prepared transaction. Nothing touches the network or a wallet.

    node src/cli.js risk NVDA --price 210 --threshold 200 --amount 50
      Print a local risk check for a planned rule. It flags stale
      prices, threshold distance, large planned amounts, NAV limits
      and the US availability limit. Nothing touches the network.

    node src/cli.js portfolio NVDA:60,MSFT:40
      Print a portfolio concentration check from USDC values. This is
      research output only, not a recommendation.

    node src/cli.js watch "<instruction>" --wallet 0x...
      Watch the live price. Options:
        --interval <sec>   Seconds between checks. Default 60.
        --max-polls <n>    Stop after n checks.
        --fee <100|500|3000|10000>
                           Uniswap pool fee tier. Default 3000.
        --slippage <bps>   Slippage guard in basis points. Default 100.

The wallet address is passed at run time and never stored. It is the
recipient of the swap output.

## Prices

The Tokenized Stocks API publishes a NAV price for some tokens and
none for others. On 19 Nov 2026, 12 of 89 listed tokens had a NAV
price. NAV updates while the market is open and stops after close, so
an evening rule can sit on a stale price until the next session. The
6 hour age limit is set in src/config.js.

NAV is a reference price, not a trade price. The prepared swap uses it
to size the trade and set the minimum output. Check the live pool
price on a DEX interface before approving.

## Limits

The prepared swap assumes a Uniswap V3 pool exists for the pair at
the chosen fee tier. StockPilot does not check pool liquidity. If no
pool exists at that tier, the swap reverts on chain and costs gas.
Check the pool first.

Tokenized stocks are issued by Coinbase Onchain SPV Ltd in the Abu
Dhabi Global Market and are available only outside the United States.
This project is not affiliated with Coinbase, Base, or any listed
company. Holding a tokenized stock gives economic exposure to the
shares; it does not give voting rights or shareholder status.

## Files

    src/config.js   API base URL, chain id, contract addresses, defaults
    src/api.js      Tokenized Stocks API client and price reads
    src/parse.js    Plain-language instruction parser
    src/rules.js    Rule state and the trigger check
    src/risk.js     Rule and portfolio risk checks
    src/swap.js     Uniswap V3 calldata builder
    src/loop.js     The watch loop
    src/demo.js     Seeded fake feed and the demo run
    src/cli.js      Command line interface
    test/           Unit tests (node:test, no framework)
