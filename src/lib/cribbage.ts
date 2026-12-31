import {
  type StdCard,
  type LogEntryLike,
  createStandard52Deck,
  rankShort,
  stdCardName,
} from "./card_utils";

export type CribPlayer = "player" | "bot";
export type CribPhase = "discard" | "pegging" | "show" | "gameover";

export interface ShowBreakdown {
  owner: CribPlayer;
  label: string;
  cards: StdCard[];
  starter: StdCard;
  fifteens: number;
  pairs: number;
  runs: number;
  flush: number;
  nobs: number;
  total: number;
  details: string[];
}

export interface CribLogEntry extends LogEntryLike {}

export interface CribbageState {
  scores: Record<CribPlayer, number>;
  prevScores: Record<CribPlayer, number>; // back pegs on the board!
  dealer: CribPlayer;
  phase: CribPhase;
  turn: CribPlayer;
  handNumber: number;
  targetScore: number;

  // Original 6-card deal -> kept 4 cards + 2 crib
  hands: Record<CribPlayer, StdCard[]>; // during discard: 6 cards; during pegging: remaining unplayed cards; during show: kept 4
  keptHands: Record<CribPlayer, StdCard[]>;
  crib: StdCard[];
  starter: StdCard | null;

  // Pegging state
  sequence: Array<{ card: StdCard; owner: CribPlayer }>;
  playedHistory: Array<{ card: StdCard; owner: CribPlayer }>;
  runningCount: number;
  lastPlayBy: CribPlayer | null;
  goCalledBy: CribPlayer[];

  // Show breakdowns (populated at end of pegging)
  showResults: ShowBreakdown[];
  winner: CribPlayer | null;
  winReason: string;
  log: CribLogEntry[];
  nextLogId: number;
}

export const TARGET_SCORE = 121;

export function pipValue(card: StdCard): number {
  return Math.min(10, card.rank);
}

export function otherCribPlayer(p: CribPlayer): CribPlayer {
  return p === "player" ? "bot" : "player";
}

function pushLog(
  state: CribbageState,
  message: string,
  tone: CribLogEntry["tone"],
  badge?: string,
): void {
  state.log.unshift({
    id: state.nextLogId++,
    message,
    tone,
    badge,
  });
  if (state.log.length > 30) state.log.length = 30;
}

function addPoints(
  state: CribbageState,
  who: CribPlayer,
  pts: number,
  reason: string,
): boolean {
  if (pts <= 0) return false;
  state.prevScores[who] = state.scores[who];
  state.scores[who] = Math.min(state.targetScore, state.scores[who] + pts);
  const whoLabel = who === "player" ? "You" : "Bot";
  pushLog(state, `${whoLabel} +${pts} (${reason})`, who, `+${pts}`);
  if (state.scores[who] >= state.targetScore && !state.winner) {
    state.winner = who;
    state.phase = "gameover";
    state.winReason = `${whoLabel} pegged out (${state.scores.player}–${state.scores.bot}) via ${reason}!`;
    pushLog(state, state.winReason, "system");
    return true;
  }
  return false;
}

export function createCribbageGame(firstDealer: CribPlayer = "bot"): CribbageState {
  const state: CribbageState = {
    scores: { player: 0, bot: 0 },
    prevScores: { player: 0, bot: 0 },
    dealer: firstDealer,
    phase: "discard",
    turn: "player",
    handNumber: 0,
    targetScore: TARGET_SCORE,
    hands: { player: [], bot: [] },
    keptHands: { player: [], bot: [] },
    crib: [],
    starter: null,
    sequence: [],
    playedHistory: [],
    runningCount: 0,
    lastPlayBy: null,
    goCalledBy: [],
    showResults: [],
    winner: null,
    winReason: "",
    log: [],
    nextLogId: 1,
  };
  dealNextCribbageHand(state, true);
  return state;
}

export function dealNextCribbageHand(state: CribbageState, keepDealer = false): void {
  if (state.winner) return;
  if (!keepDealer) {
    state.dealer = otherCribPlayer(state.dealer);
  }
  state.handNumber++;
  const deck = createStandard52Deck(false);

  const playerDeal = deck.splice(0, 6).sort((a, b) => a.rank - b.rank);
  const botDeal = deck.splice(0, 6).sort((a, b) => a.rank - b.rank);

  state.hands = { player: playerDeal, bot: botDeal };
  state.keptHands = { player: [], bot: [] };
  state.crib = [];
  state.starter = deck[0]; // cut candidate preserved after discards
  state.sequence = [];
  state.playedHistory = [];
  state.runningCount = 0;
  state.lastPlayBy = null;
  state.goCalledBy = [];
  state.showResults = [];
  state.phase = "discard";
  state.turn = "player";

  pushLog(
    state,
    `--- Round #${state.handNumber}: ${state.dealer === "player" ? "Your" : "Bot's"} Crib ---`,
    "system",
  );
}

// =====================================================================
// Exact Show Scoring (Hand / Crib + Starter)
// =====================================================================

export function scoreCribbageShow(
  fourCards: StdCard[],
  starter: StdCard,
  isCrib: boolean,
  owner: CribPlayer,
  label: string,
): ShowBreakdown {
  const all = [...fourCards, starter];
  const details: string[] = [];

  // 1. Fifteens (all non-empty subsets summing to 15)
  let fifteenCount = 0;
  for (let mask = 1; mask < 32; mask++) {
    let sum = 0;
    for (let i = 0; i < 5; i++) {
      if (mask & (1 << i)) sum += pipValue(all[i]);
    }
    if (sum === 15) fifteenCount++;
  }
  const fifteens = fifteenCount * 2;
  if (fifteens > 0) details.push(`15s (${fifteenCount}×2 = ${fifteens})`);

  // 2. Pairs
  let pairCount = 0;
  for (let i = 0; i < 5; i++) {
    for (let j = i + 1; j < 5; j++) {
      if (all[i].rank === all[j].rank) pairCount++;
    }
  }
  const pairs = pairCount * 2;
  if (pairs > 0) details.push(`Pairs (${pairCount}×2 = ${pairs})`);

  // 3. Runs (maximal consecutive rank segments of length >= 3, multiplied by rank counts)
  const rankCounts = new Array<number>(14).fill(0);
  for (const c of all) rankCounts[c.rank]++;
  let runs = 0;
  let r = 1;
  while (r <= 13) {
    if (rankCounts[r] === 0) {
      r++;
      continue;
    }
    let end = r;
    let mult = rankCounts[r];
    while (end + 1 <= 13 && rankCounts[end + 1] > 0) {
      end++;
      mult *= rankCounts[end];
    }
    const len = end - r + 1;
    if (len >= 3) {
      const pts = len * mult;
      runs += pts;
      details.push(
        mult > 1
          ? `Run of ${len} ×${mult} (${pts})`
          : `Run ${rankShort(r)}–${rankShort(end)} (${pts})`,
      );
    }
    r = end + 1;
  }

  // 4. Flush
  let flush = 0;
  const handSuit = fourCards[0]?.suit;
  if (handSuit && fourCards.every((c) => c.suit === handSuit)) {
    if (starter.suit === handSuit) {
      flush = 5;
      details.push("5-card Flush (5)");
    } else if (!isCrib) {
      flush = 4;
      details.push("4-card Flush (4)");
    }
  }

  // 5. His Nobs (Jack in hand matching Starter's suit)
  const hasNobs = fourCards.some((c) => c.rank === 11 && c.suit === starter.suit);
  const nobs = hasNobs ? 1 : 0;
  if (nobs > 0) details.push("His Nobs (1)");

  const total = fifteens + pairs + runs + flush + nobs;
  return {
    owner,
    label,
    cards: fourCards.slice(),
    starter,
    fifteens,
    pairs,
    runs,
    flush,
    nobs,
    total,
    details,
  };
}

// Lightweight score evaluator for bot discard decisions
function quickHandScore(fourCards: StdCard[], starter: StdCard): number {
  return scoreCribbageShow(fourCards, starter, false, "bot", "").total;
}

function quickCribAdjust(discardTwo: StdCard[], isOwnCrib: boolean): number {
  const [a, b] = discardTwo;
  let est = 0;
  if (a.rank === b.rank) est += 2;
  if (pipValue(a) + pipValue(b) === 15) est += 2;
  if (a.rank === 5 || b.rank === 5) est += 2;
  if (Math.abs(a.rank - b.rank) === 1) est += 1.2;
  if (Math.abs(a.rank - b.rank) === 2) est += 0.6;
  if (a.suit === b.suit) est += 0.4;
  return isOwnCrib ? est : -est;
}

export function chooseBotDiscards(
  sixCards: StdCard[],
  botIsDealer: boolean,
): [string, string] {
  // Sample 13 representative starter ranks across remaining cards for fast accurate discard search
  const usedIds = new Set(sixCards.map((c) => c.id));
  const sampleStarters: StdCard[] = [];
  for (let rank = 1; rank <= 13; rank++) {
    const suit = (["S", "H", "D", "C"] as const).find((s) => !usedIds.has(`${rankShort(rank)}${s}`));
    if (suit) sampleStarters.push({ id: `${rankShort(rank)}${suit}`, suit, rank });
  }

  let bestScore = -Infinity;
  let bestPair: [string, string] = [sixCards[0].id, sixCards[1].id];

  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 6; j++) {
      const kept: StdCard[] = [];
      for (let k = 0; k < 6; k++) {
        if (k !== i && k !== j) kept.push(sixCards[k]);
      }
      let avg = 0;
      for (const st of sampleStarters) {
        avg += quickHandScore(kept, st);
      }
      avg /= Math.max(1, sampleStarters.length);
      const totalEst = avg + quickCribAdjust([sixCards[i], sixCards[j]], botIsDealer);
      if (totalEst > bestScore) {
        bestScore = totalEst;
        bestPair = [sixCards[i].id, sixCards[j].id];
      }
    }
  }
  return bestPair;
}

export function submitPlayerDiscards(
  state: CribbageState,
  cardIds: [string, string],
): boolean {
  if (state.phase !== "discard" || state.winner) return false;
  if (cardIds[0] === cardIds[1]) return false;

  const pHand = state.hands.player;
  const discardSet = new Set(cardIds);
  const discarded = pHand.filter((c) => discardSet.has(c.id));
  const keptPlayer = pHand.filter((c) => !discardSet.has(c.id));
  if (discarded.length !== 2 || keptPlayer.length !== 4) return false;

  // Bot selects 2 discards too
  const botDiscIds = chooseBotDiscards(state.hands.bot, state.dealer === "bot");
  const botSet = new Set(botDiscIds);
  const botDiscarded = state.hands.bot.filter((c) => botSet.has(c.id));
  const keptBot = state.hands.bot.filter((c) => !botSet.has(c.id));

  state.keptHands = {
    player: keptPlayer.slice(),
    bot: keptBot.slice(),
  };
  state.hands = {
    player: keptPlayer.slice(),
    bot: keptBot.slice(),
  };
  state.crib = [...discarded, ...botDiscarded];
  state.phase = "pegging";
  state.turn = otherCribPlayer(state.dealer); // non-dealer leads pegging

  pushLog(
    state,
    `Crib formed. Cut Starter: ${stdCardName(state.starter!)}.`,
    "system",
  );

  // His Heels: Starter is a Jack -> Dealer immediately scores +2
  if (state.starter && state.starter.rank === 11) {
    if (addPoints(state, state.dealer, 2, "His Heels — Jack cut")) {
      return true;
    }
  }

  return true;
}

// =====================================================================
// Pegging Rules (15, 31, Pairs, Runs, Go)
// =====================================================================

export function scorePeggingSequence(
  sequence: Array<{ card: StdCard; owner: CribPlayer }>,
  newTotal: number,
): { points: number; reasons: string[] } {
  let points = 0;
  const reasons: string[] = [];

  if (newTotal === 15) {
    points += 2;
    reasons.push("15 for 2");
  } else if (newTotal === 31) {
    points += 2;
    reasons.push("31 for 2");
  }

  // Pairs from the end of current sequence
  const n = sequence.length;
  const lastRank = sequence[n - 1].card.rank;
  let sameCount = 1;
  for (let i = n - 2; i >= 0; i--) {
    if (sequence[i].card.rank === lastRank) sameCount++;
    else break;
  }
  if (sameCount === 2) {
    points += 2;
    reasons.push("Pair for 2");
  } else if (sameCount === 3) {
    points += 6;
    reasons.push("Three of a kind for 6");
  } else if (sameCount === 4) {
    points += 12;
    reasons.push("Four of a kind for 12");
  }

  // Runs of length >= 3 ending at the last card (any order, distinct ranks)
  for (let len = n; len >= 3; len--) {
    const slice = sequence.slice(n - len).map((e) => e.card.rank);
    const uniq = new Set(slice);
    if (uniq.size !== len) continue;
    const min = Math.min(...slice);
    const max = Math.max(...slice);
    if (max - min === len - 1) {
      points += len;
      reasons.push(`Run of ${len}`);
      break;
    }
  }

  return { points, reasons };
}

export function canPlayPeggingCard(state: CribbageState, card: StdCard): boolean {
  return state.runningCount + pipValue(card) <= 31;
}

export function hasPlayablePeggingCard(
  state: CribbageState,
  who: CribPlayer,
): boolean {
  return state.hands[who].some((c) => canPlayPeggingCard(state, c));
}

function transitionToShow(state: CribbageState): void {
  if (state.winner) return;
  state.phase = "show";

  const pone = otherCribPlayer(state.dealer);
  const starter = state.starter!;

  const poneShow = scoreCribbageShow(
    state.keptHands[pone],
    starter,
    false,
    pone,
    pone === "player" ? "Your Hand" : "Bot's Hand",
  );
  const dealerShow = scoreCribbageShow(
    state.keptHands[state.dealer],
    starter,
    false,
    state.dealer,
    state.dealer === "player" ? "Your Hand" : "Bot's Hand",
  );
  const cribShow = scoreCribbageShow(
    state.crib,
    starter,
    true,
    state.dealer,
    state.dealer === "player" ? "Your Crib" : "Bot's Crib",
  );

  // Score in strict Cribbage order: Pone Hand -> Dealer Hand -> Dealer Crib
  state.showResults = [];

  state.showResults.push(poneShow);
  if (addPoints(state, pone, poneShow.total, poneShow.label)) return;

  state.showResults.push(dealerShow);
  if (addPoints(state, state.dealer, dealerShow.total, dealerShow.label)) return;

  state.showResults.push(cribShow);
  addPoints(state, state.dealer, cribShow.total, cribShow.label);
}

function advancePeggingAfterPlayOrGo(state: CribbageState): void {
  if (state.winner) return;

  const pLeft = state.hands.player.length;
  const bLeft = state.hands.bot.length;

  // All 8 cards played -> last card +1 if count < 31, then Show!
  if (pLeft === 0 && bLeft === 0) {
    if (state.runningCount > 0 && state.runningCount < 31 && state.lastPlayBy) {
      if (addPoints(state, state.lastPlayBy, 1, "Last card")) return;
    }
    transitionToShow(state);
    return;
  }

  // Hit 31 -> already scored +2; reset count and pass lead to other player (if they have cards)
  if (state.runningCount === 31) {
    state.runningCount = 0;
    state.sequence = [];
    state.goCalledBy = [];
    const nextLead = otherCribPlayer(state.lastPlayBy!);
    state.turn = state.hands[nextLead].length > 0 ? nextLead : state.lastPlayBy!;
    return;
  }

  const next = otherCribPlayer(state.turn);
  if (hasPlayablePeggingCard(state, next)) {
    state.turn = next;
    return;
  }

  // Next player cannot play -> check if current player can keep playing
  if (hasPlayablePeggingCard(state, state.turn)) {
    if (!state.goCalledBy.includes(next)) {
      state.goCalledBy.push(next);
      pushLog(state, `${next === "player" ? "You" : "Bot"}: Go!`, next);
    }
    // Same player continues playing
    return;
  }

  // Neither player can play under 31 -> lastPlayBy scores +1 for Go, reset sequence!
  if (state.lastPlayBy && state.runningCount > 0) {
    if (addPoints(state, state.lastPlayBy, 1, "Go")) return;
  }
  const nextLead = otherCribPlayer(state.lastPlayBy!);
  state.runningCount = 0;
  state.sequence = [];
  state.goCalledBy = [];
  state.turn = state.hands[nextLead].length > 0 ? nextLead : state.lastPlayBy!;
}

export function playPeggingCard(
  state: CribbageState,
  who: CribPlayer,
  cardId: string,
): { ok: boolean; scored: number; reasons: string[] } {
  if (state.phase !== "pegging" || state.turn !== who || state.winner) {
    return { ok: false, scored: 0, reasons: [] };
  }
  const hand = state.hands[who];
  const idx = hand.findIndex((c) => c.id === cardId);
  if (idx === -1) return { ok: false, scored: 0, reasons: [] };

  const card = hand[idx];
  if (!canPlayPeggingCard(state, card)) {
    return { ok: false, scored: 0, reasons: [] };
  }

  hand.splice(idx, 1);
  state.sequence.push({ card, owner: who });
  state.playedHistory.push({ card, owner: who });
  state.runningCount += pipValue(card);
  state.lastPlayBy = who;

  const { points, reasons } = scorePeggingSequence(state.sequence, state.runningCount);
  const whoLabel = who === "player" ? "You" : "Bot";
  pushLog(
    state,
    `${whoLabel} played ${stdCardName(card)} (${state.runningCount}).`,
    who,
    points > 0 ? `+${points}` : undefined,
  );

  if (points > 0) {
    if (addPoints(state, who, points, reasons.join(" + "))) {
      return { ok: true, scored: points, reasons };
    }
  }

  advancePeggingAfterPlayOrGo(state);
  return { ok: true, scored: points, reasons };
}

export function chooseBotPeggingCard(state: CribbageState): string | null {
  const playable = state.hands.bot.filter((c) => canPlayPeggingCard(state, c));
  if (playable.length === 0) return null;

  let bestId = playable[0].id;
  let bestVal = -Infinity;

  for (const card of playable) {
    const newCount = state.runningCount + pipValue(card);
    const { points } = scorePeggingSequence(
      [...state.sequence, { card, owner: "bot" }],
      newCount,
    );
    let val = points * 10;

    // Avoid leaving count at 5 or 21 (easy 15/31 for opponent)
    if (newCount === 5 || newCount === 21) val -= 3.5;
    // Slight preference to lead lower or pair-safe cards early
    if (state.sequence.length === 0 && card.rank <= 4) val += 1.2;
    if (state.sequence.length === 0 && pipValue(card) === 5) val -= 4;
    // Prefer getting close to 31 for Go
    if (newCount >= 26 && newCount < 31) val += 1.5;

    if (val > bestVal) {
      bestVal = val;
      bestId = card.id;
    }
  }
  return bestId;
}
