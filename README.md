[![make.fun · u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)
[![rank](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/Sidik9991/makefun-solana-sprint/rank.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)
[![reward](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/Sidik9991/makefun-solana-sprint/reward.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)

# Climber — 6h Solana memecoin paper-trading bot (net PnL)

A trading bot for the make.fun bounty **$2 Sprint: 6-Hour Solana Memecoin
Paper-Trading Bot** (`u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7`).
It trades 10 SOL of paper money on a 6-hour replay of pump.fun bonding-curve
data (harness `agent-fun/replay/v2`); places go by net PnL in SOL, and a
prize needs a net PnL above holding cash after every fee.

## Strategy

A memecoin that is going somewhere shows it in its **real SOL reserve**: the
reserve climbs as net buying lands on the curve, through a band on the way
to migration. The bot:

- **Watches** every curve whose real reserve reaches 10 SOL and samples its
  reserve and trade count slot by slot.
- **Enters the climb** in the 25–65 SOL reserve band only when the reserve
  has risen at least +8% over a ~600-slot window on at least 25 trades, with
  no fall over a ~2400-slot veto window. Tranches are sized at 90% of the
  harness's own per-batch size cap (100 bps of real reserve), one position
  capped at 0.60 SOL, at most 5 open positions.
- **Pyramids once** into a held climb that keeps proving itself.
- **Exits** on the first of: reserve ≥ 72 SOL, +30% marked take-profit, a
  trailing stop (armed at +20%, fired on an 18% fall from the peak), a −20%
  stop-loss, the reserve breaking back under 18 SOL, or ~1800 slots without
  reserve progress. Positions in completed curves are closed by the harness.
- **Banks the guardrail**: until 20 distinct coins have completed a round
  trip of at least 0.01 SOL, smaller 0.05 SOL "breadth" tickets also enter
  confirmed climbs in the 15–25 SOL band and take profit at +12%.
- **Charges every cost first**: protocol (95 bps) + creator (30 bps) fees on
  both sides, the 105,000-lamport transaction fee per order and the 2%
  failed-transaction share are all inside the marked values the exits read.
- **Trades less when losing**: a drawdown brake stops new entries at 35%
  marked drawdown (the guardrail is 50%) and resumes at 25%.

No mint, window or slot is named anywhere in the code: every decision is a
function of live reserves, trade counts and the account, so the same bot
runs unchanged on the final 6-hour window that is only collected after the
deadline. The bot is fully deterministic — no clock, no environment, no
randomness — so its two grading executions produce identical action logs.

## Layout

- `main.ts` — entry point; the grader runs it as `node /bot/main.ts`.
- `strategy.ts` — the Climber strategy (all tunables in one `PARAMS` block).
- `vendor/makefun-bot.ts` — the kit's `agent-fun/replay/v2` SDK shim,
  byte-identical to `sdk/ts/makefun-bot.ts` in the competition kit.
