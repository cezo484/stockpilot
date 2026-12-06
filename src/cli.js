// StockPilot command line.
//
//   node src/cli.js price NVDA
//     Print the current NAV price for a ticker.
//
//   node src/cli.js parse "buy $50 of NVDA if it drops below $200"
//     Parse an instruction and show the rule it makes.
//
//   node src/cli.js demo
//     Run the full loop against a fake price feed. Nothing touches
//     the network or a wallet.
//
//   node src/cli.js watch "buy $50 of NVDA if it drops below $200" --wallet 0x...
//     Watch the live price. When the condition hits, print the prepared
//     swap for approval. Nothing is sent or signed.
import { listTokens, getPrice, matchTokens } from './api.js';
import { parseInstruction, ParseError } from './parse.js';
import { createRule, describe } from './rules.js';
import { prepareSwap, SwapError } from './swap.js';
import { runWatch } from './loop.js';
import { runDemo } from './demo.js';
import { assessPortfolioRisk, assessRuleRisk, parsePositions, RiskError } from './risk.js';
import { DEFAULT_POLL_INTERVAL_MS, POOL_FEES } from './config.js';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

const HELP = `StockPilot: conditional orders for Base tokenized stocks.

Usage:
  price <ticker>                      Show the current NAV price.
  parse "<instruction>"               Parse an instruction into a rule.
  demo                                Run the loop on a fake price feed.
  risk <ticker> --price 210 --threshold 200 --amount 50
                                      Print a local risk check. No network.
  portfolio NVDA:60,MSFT:40           Print portfolio concentration risk.
  watch "<instruction>" --wallet 0x.. Watch the live price and prepare
                                      the swap when the condition hits.

Options for watch:
  --wallet 0x...     Your wallet address. It receives the swap output.
                     Required. Never stored, used only for this run.
  --interval <sec>   Seconds between price checks. Default 60.
  --max-polls <n>    Stop after n checks. Default: run until triggered.
  --fee <100|500|3000|10000>
                     Uniswap pool fee tier. Default 3000.
  --slippage <bps>   Slippage guard in basis points. Default 100 (1%).

Examples:
  node src/cli.js price NVDA
  node src/cli.js parse "buy $50 of NVDA if it drops below $200"
  node src/cli.js watch "buy $50 of NVDA if it drops below $200" --wallet 0xYOUR_WALLET

StockPilot never signs and never holds keys. A triggered rule only
prepares a transaction; you approve it from your own wallet.
`;

function fail(message) {
  console.error(`Error: ${message}`);
  process.exitCode = 1;
}

function parseFlags(args) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i].startsWith('--')) {
      const name = args[i].slice(2);
      const value = args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : 'true';
      if (value !== 'true') i += 1;
      flags[name] = value;
    } else {
      rest.push(args[i]);
    }
  }
  return { flags, rest };
}

async function cmdPrice(ticker) {
  if (!ticker) {
    fail('Give a ticker: node src/cli.js price NVDA');
    return;
  }
  const reading = await getPrice(ticker);
  console.log(`${reading.symbol}: $${reading.price}`);
  console.log(`Updated: ${reading.updatedAt} (${Math.round(reading.ageMs / 1000)}s ago)`);
  console.log(`Contract: ${reading.contractAddress}`);
}

async function cmdParse(instruction) {
  if (!instruction) {
    fail('Give an instruction in quotes, for example: node src/cli.js parse "buy $50 of NVDA if it drops below $200"');
    return;
  }
  const tokens = await listTokens();
  const parsed = parseInstruction(instruction, (candidate) => matchTokens(tokens, candidate));
  console.log(JSON.stringify(parsed, null, 2));
}

function cmdRisk(ticker, flags) {
  if (!ticker) {
    fail('Give a ticker: node src/cli.js risk NVDA --price 210 --threshold 200 --amount 50');
    return;
  }
  const rule = {
    side: flags.side || 'buy',
    ticker: ticker.toUpperCase(),
    direction: flags.direction || 'below',
    threshold: Number(flags.threshold),
    amountUsdc: Number(flags.amount),
  };
  const reading = {
    price: Number(flags.price),
    ageMs: Number(flags['age-minutes'] || 0) * 60 * 1000,
  };
  console.log(JSON.stringify(assessRuleRisk(rule, reading), null, 2));
}

function cmdPortfolio(text) {
  if (!text) {
    fail('Give positions: node src/cli.js portfolio NVDA:60,MSFT:40');
    return;
  }
  console.log(JSON.stringify(assessPortfolioRisk(parsePositions(text)), null, 2));
}

async function cmdWatch(instruction, flags) {
  if (!instruction) {
    fail('Give an instruction in quotes, for example: node src/cli.js watch "buy $50 of NVDA if it drops below $200" --wallet 0xYOUR_WALLET');
    return;
  }
  const wallet = flags.wallet;
  if (!wallet || !/^0x[0-9a-fA-F]{40}$/.test(wallet) || wallet.toLowerCase() === ZERO_ADDRESS) {
    fail('Pass your wallet with --wallet 0x... (40 hex characters). It receives the swap output.');
    return;
  }
  let intervalMs = DEFAULT_POLL_INTERVAL_MS;
  if (flags.interval !== undefined) {
    const seconds = Number(flags.interval);
    if (!Number.isFinite(seconds) || seconds < 5 || seconds > 3600) {
      fail('--interval must be between 5 and 3600 seconds.');
      return;
    }
    intervalMs = seconds * 1000;
  }
  let maxPolls = Infinity;
  if (flags['max-polls'] !== undefined) {
    maxPolls = Number(flags['max-polls']);
    if (!Number.isInteger(maxPolls) || maxPolls <= 0) {
      fail('--max-polls must be a positive whole number.');
      return;
    }
  }
  let fee;
  if (flags.fee !== undefined) {
    fee = Number(flags.fee);
    if (!POOL_FEES.includes(fee)) {
      fail(`--fee must be one of: ${POOL_FEES.join(', ')}.`);
      return;
    }
  }
  let slippageBps;
  if (flags.slippage !== undefined) {
    slippageBps = Number(flags.slippage);
    if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 10000) {
      fail('--slippage must be a whole number between 0 and 10000.');
      return;
    }
  }

  const tokens = await listTokens();
  const parsed = parseInstruction(instruction, (candidate) => matchTokens(tokens, candidate));
  const rule = createRule(parsed);
  console.log(`Watching: ${describe(rule)}`);
  console.log(`Polling every ${intervalMs / 1000}s. Press Ctrl+C to stop.`);
  console.log('');

  const result = await runWatch({
    rule,
    getPrice: (ticker) => getPrice(ticker),
    intervalMs,
    maxPolls,
    onPoll: ({ poll, reading, error, fired }) => {
      if (error) {
        console.log(`Poll ${poll}: price read failed: ${error}`);
      } else {
        console.log(`Poll ${poll}: ${reading.symbol} $${reading.price} (updated ${reading.updatedAt})${fired ? '  TRIGGERED' : ''}`);
      }
    },
    onTrigger: async (firedRule, reading) => {
      const prepared = prepareSwap({ rule: firedRule, price: reading.price, recipient: wallet, fee, slippageBps });
      console.log('');
      console.log(`Triggered at $${reading.price}. Prepared transaction (not sent):`);
      console.log(JSON.stringify(prepared, null, 2));
      console.log('');
      console.log('Review it, then approve it from your own wallet. StockPilot sends nothing on its own.');
    },
  });

  if (!result.triggered) {
    console.log(`Stopped after ${result.polls} polls without a trigger.`);
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    console.log(HELP);
    return;
  }
  try {
    if (command === 'price') await cmdPrice(args[0]);
    else if (command === 'parse') await cmdParse(args.join(' '));
    else if (command === 'demo') await runDemo();
    else if (command === 'risk') {
      const { flags, rest } = parseFlags(args);
      cmdRisk(rest[0], flags);
    }
    else if (command === 'portfolio') cmdPortfolio(args.join(''));
    else if (command === 'watch') {
      const { flags, rest } = parseFlags(args);
      await cmdWatch(rest.join(' '), flags);
    } else {
      fail(`Unknown command "${command}". Run without arguments for help.`);
    }
  } catch (err) {
    if (err instanceof ParseError || err instanceof SwapError || err instanceof RiskError || err.name === 'ApiError') {
      fail(err.message);
    } else {
      throw err;
    }
  }
}

main();
