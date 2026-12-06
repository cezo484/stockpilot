// The watch loop: poll a price source, evaluate the rule, stop on the
// first trigger. The price source is injected, so the same loop runs
// against the live API or a fake feed in demo mode.
//
// A failed price read does not kill the loop. It is reported through
// onPoll and the loop waits for the next poll.
import { DEFAULT_POLL_INTERVAL_MS } from './config.js';
import { evaluate, markTriggered } from './rules.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runWatch({
  rule,
  getPrice,
  intervalMs = DEFAULT_POLL_INTERVAL_MS,
  maxPolls = Infinity,
  onPoll = () => {},
  onTrigger = () => {},
}) {
  // A zero, negative, or non-finite interval would turn the watcher into
  // a tight loop against the price API. The demo uses 400 ms, so the
  // floor stays below that.
  if (!Number.isFinite(intervalMs) || intervalMs < 100) {
    throw new Error(`Bad poll interval: ${intervalMs}`);
  }
  if (!(maxPolls === Infinity || (Number.isInteger(maxPolls) && maxPolls > 0))) {
    throw new Error(`Bad max polls: ${maxPolls}`);
  }
  let polls = 0;
  while (polls < maxPolls) {
    polls += 1;
    let reading;
    try {
      reading = await getPrice(rule.ticker);
    } catch (err) {
      onPoll({ poll: polls, error: err?.message || String(err) });
      if (polls < maxPolls) await sleep(intervalMs);
      continue;
    }

    const result = evaluate(rule, reading.price);
    onPoll({ poll: polls, reading, fired: result.fired, reason: result.reason });

    if (result.fired) {
      markTriggered(rule, reading.price);
      await onTrigger(rule, reading);
      return { triggered: true, polls, rule };
    }

    if (polls < maxPolls) await sleep(intervalMs);
  }
  return { triggered: false, polls, rule };
}
