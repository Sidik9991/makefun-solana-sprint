// Climber strategy for the pump.fun replay harness (agent-fun/replay/v2).
//
// Idea: a memecoin that is going somewhere shows it in its real SOL reserve.
// The reserve climbs as net buying lands on the curve, and it climbs through
// a band (roughly 25-65 SOL) on the way to migration. This bot buys into
// that climb only when the reserve has actually risen over a measured
// window on real trade flow, sizes each tranche against the harness's own
// per-batch size cap, and sells on the first of: the reserve reaching the
// exit zone, a take-profit on the position's marked value, a trailing stop
// after a real run-up, a hard stop-loss, the reserve breaking back down, or
// the climb stalling. A second, smaller ticket type ("breadth") keeps the
// entry on the right side of the competition's guardrail: round trips of at
// least 0.01 SOL on at least 20 distinct coins, with max drawdown <= 50%.
//
// Robustness rules baked in (a previous overfit entry turned +2.93 SOL on
// the dev window into -0.83 SOL on the final):
// - No mint, window or slot is named anywhere: every decision is a function
//   of the live reserves, trade counts and the account, so the same code
//   runs unchanged on a final window that does not exist yet.
// - Every cost is charged before a trade is taken: protocol + creator fees
//   on both sides, the per-order transaction fee, and the 2% failed-tx
//   share, all inside the mark-to-market the exits read.
// - The bot trades less when it is losing: a drawdown brake stops new
//   entries long before the 50% guardrail is in danger.
// - Fully deterministic: no clock, no environment, no Math.random. The two
//   grading executions see the same inputs and produce the same orders.

import type { Bot, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

const SOL = 1_000_000_000n;
const BPS_DENOM = 10_000n;

// ---------------------------------------------------------------- tunables

export const PARAMS = {
  /** Entry band for a core climb, in real SOL reserve. */
  entryMinReserve: 25n * SOL,
  entryMaxReserve: 55n * SOL,
  /** Reserve level at which a held climb is sold into strength. */
  exitReserve: 72n * SOL,
  /** Reserve level under which a held climb counts as broken. */
  reserveBreak: 18n * SOL,
  // v2 (2026-12-01): v1 backtest net -3.46 SOL, win rate 11.3% — the entry
  // bought the top of a finished move (+8%/600 slots measured after the
  // fact) and the exits were too slow (TP +30% almost never hit, SL -20%
  // and the 1800-slot stall ate the rest). v2 tightens the entry to climbs
  // that are still rising, takes profit much earlier, and sizes down.
  // v3 (2026-12-01): v2 backtest net -3.52 SOL, win rate up to 25.1% but
  // round trips up to 199 and curve fees alone 1.49 SOL (42% of the loss):
  // the exits were right, the volume was the disease. v3 cuts volume hard
  // (a stronger climb bar, at most 2 entries per mint, pyramid off, breadth
  // on a far stricter bar at less than half size) and sizes down again.
  /** Climb test: look-back window and the rise it must show. */
  growthWindowSlots: 600,
  growthMinBps: 2500,
  /** Freshness test: the rise must still be alive in the last short window,
      so the bot does not buy a peak that has already rolled over. */
  growthShortWindowSlots: 120,
  growthShortMinBps: 300,
  /** Slower veto window: a fall over this window blocks an entry. */
  growthLongWindowSlots: 2400,
  /** Trades inside the climb window: the rise must be traded, not one print. */
  minTradesInWindow: 60,
  /** A mint is alive when its last trade is at most this many slots back. */
  aliveWithinSlots: 120,
  /** Start watching a curve once its real reserve reaches this. */
  watchMinReserve: 10n * SOL,
  /** Drop a watched curve that fades under this with no position held. */
  forgetBelowReserve: 6n * SOL,
  /** Drop a watched curve untraded for this long with no position held. */
  forgetStaleSlots: 3600,
  /** Share of the harness per-batch size cap one tranche may use. */
  trancheFractionBps: 9000,
  /** Total cost one core position may accumulate. */
  maxPositionLamports: 300_000_000n,
  /** v3: pyramid off — v2's second buys added fees without a proven edge. */
  pyramidEnabled: false,
  /** v3: at most this many entries per mint per run; repeat churn on one
      coin was a main fee source in v2 (199 round trips over 40 coins). */
  maxEntriesPerMint: 2,
  /** Smallest core buy worth its fees. */
  minCoreBuyLamports: 50_000_000n,
  /** The guardrail's round-trip minimum buy (0.01 SOL). */
  minRoundTripLamports: 10_000_000n,
  /** Cash kept back so future sell fees never block an exit. */
  cashBufferLamports: 100_000_000n,
  /** Exits, on the position's marked value against its cost. */
  takeProfitBps: 1500,
  trailingArmBps: 1200,
  trailingDropBps: 800,
  stopLossBps: 1200,
  /** No reserve progress for this many slots: the climb is over, sell. */
  stallSlots: 900,
  /** Slippage tolerance: rejections are free, bad fills are not. */
  buySlippageBps: 600,
  sellSlippageBps: 800,
  /** Breadth tickets: bank the guardrail's distinct-coin round trips. */
  breadthTargetTrips: 20,
  breadthMinReserve: 15n * SOL,
  breadthSizeLamports: 20_000_000n,
  breadthTakeProfitBps: 1200,
  /** v3: breadth no longer shares the core bar — at v2's shared bar the
      0.05 SOL tickets were a fee factory. Only an exceptional low-band
      climb (far above the core bar) earns a breadth ticket now. */
  breadthGrowthMinBps: 3000,
  breadthMinTradesInWindow: 80,
  /** Drawdown brake on marked equity: stop opening, then resume. */
  drawdownBrakeBps: 3500,
  drawdownResumeBps: 2500,
};

// ---------------------------------------------------------------- helpers

interface Sample {
  slot: number;
  rq: bigint;
  trades: number;
}

interface PositionMeta {
  peakValue: bigint;
  lastProgressSlot: number;
  lastProgressRq: bigint;
  breadth: boolean;
  /** A core position may pyramid exactly once; this remembers that it did. */
  added: boolean;
}

/** Signed growth in bps of `now` against `past` (past must be > 0). */
function growthBps(now: bigint, past: bigint): bigint {
  return ((now - past) * BPS_DENOM) / past;
}

/** What a position would net if sold now: curve quote less both fee sides and the tx fee. */
function markValue(state: Parameters<Bot['onBatch']>[0], mint: Pubkey, tokens: bigint): bigint {
  if (tokens <= 0n) return 0n;
  const curve = state.curves.get(mint);
  if (curve === undefined) return 0n;
  const gross = (tokens * curve.virtual_quote_reserves) / (curve.virtual_token_reserves + tokens);
  const feeBps = BigInt(state.hello.fees.protocol_bps_fallback + state.hello.fees.creator_bps_fallback);
  const net = gross - (gross * feeBps) / BPS_DENOM - state.txFeeLamports();
  return net > 0n ? net : 0n;
}

function hasPending(state: Parameters<Bot['onBatch']>[0], mint: Pubkey, side: 'buy' | 'sell'): boolean {
  for (const p of state.pending.values()) {
    if (p.order.mint === mint && p.order.side === side) return true;
  }
  return false;
}

// ---------------------------------------------------------------- the bot

export function createClimberBot(): Bot {
  const samples = new Map<Pubkey, Sample[]>();
  const meta = new Map<Pubkey, PositionMeta>();
  const kindByMint = new Map<Pubkey, 'core' | 'breadth'>();
  const cumBuyQuote = new Map<Pubkey, bigint>();
  const roundTrips = new Set<Pubkey>();
  /** v3: entries taken per mint this run, capped by PARAMS.maxEntriesPerMint. */
  const entriesByMint = new Map<Pubkey, number>();
  let peakEquity = 0n;
  let braking = false;

  function sampleAtOrBefore(list: Sample[], slot: number): Sample | null {
    let found: Sample | null = null;
    for (const s of list) {
      if (s.slot > slot) break;
      found = s;
    }
    return found;
  }

  /** Growth over `window` slots ending now, plus the trades inside it; null when unmeasurable. */
  function climb(state: Parameters<Bot['onBatch']>[0], mint: Pubkey, window: number): { bps: bigint; trades: number } | null {
    const list = samples.get(mint);
    const curve = state.curves.get(mint);
    if (list === undefined || curve === undefined || list.length === 0) return null;
    const past = sampleAtOrBefore(list, state.slot - window);
    if (past === null || past.rq <= 0n || state.slot - past.slot < window / 2) return null;
    return { bps: growthBps(curve.real_quote_reserves, past.rq), trades: curve.trades - past.trades };
  }

  return {
    onHello(state) {
      peakEquity = BigInt(state.hello.capital.lamports);
    },

    onBatch(state, batch) {
      const caps = state.hello.caps;
      const tx = state.txFeeLamports();
      const orders: OrderInput[] = [];
      let free = state.freeCashLamports();

      // ---- learn: fills first (round trips, cumulative buys) -------------
      for (const f of batch.fills) {
        if (f.status !== 'filled') continue;
        if (f.side === 'buy') {
          cumBuyQuote.set(f.mint, (cumBuyQuote.get(f.mint) ?? 0n) + BigInt(f.quote_lamports));
        }
      }
      for (const mint of [...cumBuyQuote.keys()]) {
        if (!state.positions.has(mint) && !hasPending(state, mint, 'sell')) {
          if ((cumBuyQuote.get(mint) ?? 0n) >= PARAMS.minRoundTripLamports) roundTrips.add(mint);
          cumBuyQuote.delete(mint);
        }
      }

      // ---- watch: sample every curve that traded or is marked ------------
      const touched = new Set<Pubkey>();
      for (const e of batch.events) {
        if (e.event === 'TradeEvent') {
          const curve = state.curves.get(e.mint);
          if (curve !== undefined && (samples.has(e.mint) || curve.real_quote_reserves >= PARAMS.watchMinReserve)) {
            touched.add(e.mint);
          }
        } else if (e.event === 'CompleteEvent') {
          touched.add(e.mint);
        }
      }
      for (const m of batch.marks) touched.add(m.mint);
      for (const mint of touched) {
        const curve = state.curves.get(mint);
        if (curve === undefined) continue;
        let list = samples.get(mint);
        if (list === undefined) {
          list = [];
          samples.set(mint, list);
        }
        list.push({ slot: batch.slot, rq: curve.real_quote_reserves, trades: curve.trades });
        const cutoff = batch.slot - PARAMS.growthLongWindowSlots;
        while (list.length > 1 && list[1].slot <= cutoff) list.shift();
      }
      // Forget curves that faded or went quiet, unless money is in them.
      for (const mint of [...samples.keys()]) {
        if (state.positions.has(mint) || hasPending(state, mint, 'buy')) continue;
        const curve = state.curves.get(mint);
        const list = samples.get(mint);
        if (curve === undefined || list === undefined) continue;
        const last = list[list.length - 1];
        if (
          curve.complete ||
          curve.real_quote_reserves < PARAMS.forgetBelowReserve ||
          (last !== undefined && batch.slot - last.slot > PARAMS.forgetStaleSlots)
        ) {
          samples.delete(mint);
        }
      }

      // ---- equity and the drawdown brake ---------------------------------
      let equity = state.cash;
      for (const [mint, holding] of state.positions) {
        equity += markValue(state, mint, holding.token_amount);
      }
      if (equity > peakEquity) peakEquity = equity;
      if (peakEquity > 0n) {
        const dd = ((peakEquity - equity) * BPS_DENOM) / peakEquity;
        if (!braking && dd >= BigInt(PARAMS.drawdownBrakeBps)) braking = true;
        if (braking && dd <= BigInt(PARAMS.drawdownResumeBps)) braking = false;
      }

      // ---- exits ----------------------------------------------------------
      const soldThisBatch = new Set<Pubkey>();
      for (const [mint, holding] of state.positions) {
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (hasPending(state, mint, 'sell')) continue;
        let m = meta.get(mint);
        if (m === undefined) {
          m = {
            peakValue: markValue(state, mint, holding.token_amount),
            lastProgressSlot: batch.slot,
            lastProgressRq: curve.real_quote_reserves,
            breadth: kindByMint.get(mint) === 'breadth',
            added: false,
          };
          meta.set(mint, m);
        }
        const value = markValue(state, mint, holding.token_amount);
        if (value > m.peakValue) m.peakValue = value;
        if (curve.real_quote_reserves > m.lastProgressRq + m.lastProgressRq / 100n) {
          m.lastProgressRq = curve.real_quote_reserves;
          m.lastProgressSlot = batch.slot;
        }
        const cost = holding.cost_lamports;
        const tpBps = m.breadth ? PARAMS.breadthTakeProfitBps : PARAMS.takeProfitBps;
        const sell =
          curve.real_quote_reserves >= PARAMS.exitReserve ||
          value * BPS_DENOM >= cost * BigInt(10_000 + tpBps) ||
          (m.peakValue * BPS_DENOM >= cost * BigInt(10_000 + PARAMS.trailingArmBps) &&
            value * BPS_DENOM <= m.peakValue * BigInt(10_000 - PARAMS.trailingDropBps)) ||
          value * BPS_DENOM <= cost * BigInt(10_000 - PARAMS.stopLossBps) ||
          curve.real_quote_reserves <= PARAMS.reserveBreak ||
          batch.slot - m.lastProgressSlot >= PARAMS.stallSlots;
        if (sell && orders.length < caps.max_orders_per_batch && free >= tx) {
          orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: PARAMS.sellSlippageBps });
          soldThisBatch.add(mint);
          free -= tx;
        }
      }
      // Drop meta for positions that are gone and fully resolved.
      for (const mint of [...meta.keys()]) {
        if (!state.positions.has(mint) && !hasPending(state, mint, 'sell')) {
          meta.delete(mint);
          kindByMint.delete(mint);
        }
      }

      // ---- entries ---------------------------------------------------------
      if (!braking) {
        // Pyramid once into a core climb that is still proving itself: the
        // reserve is still rising on traded flow, has not reached the exit
        // zone, and the position has room under its cap. Breadth tickets
        // never pyramid; their job is the round trip, not the size.
        for (const [mint, holding] of state.positions) {
          if (orders.length >= caps.max_orders_per_batch) break;
          const m = meta.get(mint);
          if (!PARAMS.pyramidEnabled || m === undefined || m.breadth || m.added) continue;
          if (soldThisBatch.has(mint)) continue;
          if (hasPending(state, mint, 'buy') || hasPending(state, mint, 'sell')) continue;
          const curve = state.curves.get(mint);
          if (curve === undefined || curve.complete) continue;
          if (curve.real_quote_reserves >= PARAMS.exitReserve) continue;
          if (batch.slot - curve.reserves_slot > PARAMS.aliveWithinSlots) continue;
          const short = climb(state, mint, PARAMS.growthWindowSlots);
          if (short === null || short.bps < BigInt(PARAMS.growthMinBps) || short.trades < PARAMS.minTradesInWindow) continue;
          // v2: pyramid only while the climb is still rising right now.
          const fresh = climb(state, mint, PARAMS.growthShortWindowSlots);
          if (fresh === null || fresh.bps < BigInt(PARAMS.growthShortMinBps)) continue;
          const capNow = state.maxBuyLamports(mint);
          if (capNow <= 0n) continue;
          let amount = (capNow * BigInt(PARAMS.trancheFractionBps)) / BPS_DENOM;
          const room = PARAMS.maxPositionLamports - holding.cost_lamports;
          if (amount > room) amount = room;
          if (amount < PARAMS.minRoundTripLamports) continue;
          if (free - PARAMS.cashBufferLamports < amount + tx) continue;
          orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: PARAMS.buySlippageBps });
          m.added = true;
          free -= amount + tx;
        }

        const breadthMode = roundTrips.size < PARAMS.breadthTargetTrips;
        interface Candidate {
          mint: Pubkey;
          growth: bigint;
          breadth: boolean;
        }
        const candidates: Candidate[] = [];
        for (const mint of samples.keys()) {
          if (state.positions.has(mint) || hasPending(state, mint, 'buy') || hasPending(state, mint, 'sell')) continue;
          if ((entriesByMint.get(mint) ?? 0) >= PARAMS.maxEntriesPerMint) continue;
          const curve = state.curves.get(mint);
          if (curve === undefined || curve.complete) continue;
          if (batch.slot - curve.reserves_slot > PARAMS.aliveWithinSlots) continue;
          const rq = curve.real_quote_reserves;
          const core = rq >= PARAMS.entryMinReserve && rq <= PARAMS.entryMaxReserve;
          const breadth = breadthMode && rq >= PARAMS.breadthMinReserve && rq < PARAMS.entryMinReserve;
          if (!core && !breadth) continue;
          // v3: breadth tickets face a far higher bar than core entries —
          // at v2's shared bar they manufactured fees, not guardrail trips.
          const needBps = core ? PARAMS.growthMinBps : PARAMS.breadthGrowthMinBps;
          const needTrades = core ? PARAMS.minTradesInWindow : PARAMS.breadthMinTradesInWindow;
          const short = climb(state, mint, PARAMS.growthWindowSlots);
          if (short === null || short.bps < BigInt(needBps) || short.trades < needTrades) continue;
          // v2: the climb must still be rising in the last short window —
          // a 600-slot rise that has already rolled over is a peak, not an entry.
          const fresh = climb(state, mint, PARAMS.growthShortWindowSlots);
          if (fresh === null || fresh.bps < BigInt(PARAMS.growthShortMinBps)) continue;
          const long = climb(state, mint, PARAMS.growthLongWindowSlots);
          if (long !== null && long.bps < 0n) continue;
          candidates.push({ mint, growth: short.bps, breadth });
        }
        candidates.sort((a, b) => {
          if (a.growth !== b.growth) return a.growth > b.growth ? -1 : 1;
          return a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0;
        });
        let committed = state.committedPositionCount();
        for (const cand of candidates) {
          if (orders.length >= caps.max_orders_per_batch) break;
          if (committed >= caps.max_open_positions) break;
          const capNow = state.maxBuyLamports(cand.mint);
          if (capNow <= 0n) continue;
          const trancheCap = (capNow * BigInt(PARAMS.trancheFractionBps)) / BPS_DENOM;
          let amount: bigint;
          if (cand.breadth) {
            amount = trancheCap < PARAMS.breadthSizeLamports ? trancheCap : PARAMS.breadthSizeLamports;
            if (amount < PARAMS.minRoundTripLamports) continue;
          } else {
            amount = trancheCap;
            if (amount > PARAMS.maxPositionLamports) amount = PARAMS.maxPositionLamports;
            if (amount < PARAMS.minCoreBuyLamports) continue;
          }
          if (free - PARAMS.cashBufferLamports < amount + tx) continue;
          orders.push({ side: 'buy', mint: cand.mint, quote_lamports: amount, max_slippage_bps: PARAMS.buySlippageBps });
          kindByMint.set(cand.mint, cand.breadth ? 'breadth' : 'core');
          entriesByMint.set(cand.mint, (entriesByMint.get(cand.mint) ?? 0) + 1);
          free -= amount + tx;
          committed += 1;
        }
      }

      return orders;
    },
  };
}
