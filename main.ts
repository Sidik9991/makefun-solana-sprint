// Entry point for the 6-hour Solana memecoin paper-trading sprint.
// The grader runs this file as `node /bot/main.ts` (Node 22, types stripped,
// no build step). The wire protocol lives in the vendored SDK shim; the
// trading decisions live in strategy.ts.

import { runBot } from './vendor/makefun-bot.ts';
import { createClimberBot } from './strategy.ts';

await runBot(createClimberBot());
