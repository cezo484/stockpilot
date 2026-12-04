# StockPilot test report

Date: 4 Dec 2026

## Commands run

- `npm test`
- `node src/cli.js risk NVDA --price 210 --threshold 200 --amount 50 --age-minutes 5`
- `node src/cli.js portfolio NVDA:60,MSFT:40`
- `npm run demo`
- `ffprobe` on `video/stockpilot-demo.mp4`

## Results

- Test suite: 58 passed, 0 failed.
- Risk command: returned a low level check for NVDA at $210 versus a $200
  threshold, with NAV and US availability warnings.
- Portfolio command: returned a high concentration warning for NVDA at
  60% of a $100 sample portfolio.
- Demo: triggered at $198.24 on the seeded fake feed and printed a
  prepared transaction marked as not sent.
- Existing demo video: 1920x1080 H.264 with AAC audio, 140 seconds.

## Coverage

Tests cover the Tokenized Stocks API client, English and Turkish parsing,
rule triggering, risk checks, portfolio concentration and Uniswap V3
calldata preparation.
