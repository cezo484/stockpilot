# StockPilot demo script

## 30 second pitch

StockPilot turns a plain sentence into a watched rule for Base tokenized
stocks. It checks the NAV price, alerts when the condition hits, runs a
risk check and prepares a swap for the user to approve. It never signs
and never holds keys.

## 60 second demo

1. Show the problem: tokenized stocks exist on Base, but conditional
   orders do not.
2. Run `node src/cli.js price NVDA` and show the live NAV price.
3. Run `node src/cli.js parse "buy $50 of NVDA if it drops below $200"`.
4. Run `node src/cli.js risk NVDA --price 210 --threshold 200 --amount 50`.
5. Run `npm run demo`. The fake feed walks from $210 to $198.24 and the
   rule fires.
6. Show the prepared transaction marked as not sent. End with the safety
   line: the user approves from their own wallet.

## Backup plan

If the live API is slow, use `npm run demo` only. The demo is seeded and
repeatable, and the existing video shows the live price command from the
19 Nov 2026 session.
