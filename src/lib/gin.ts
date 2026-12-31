import {
  type LogEntryLike,
  type StdCard,
  type Suit,
  createStandard52Deck,
  stdCardName,
} from "./card_utils";

export type GinPlayer = "player" | "bot";
export type GinPhase = "firstOffer" | "draw" | "discard" | "roundOver" | "gameOver";

export interface MeldSolution {
  melds: StdCard[][];
  deadwoodCards: StdCard[];
  deadwoodPoints: number;
}

export interface GinRoundSummary {
  knocker: GinPlayer | null; // null on wall/draw
  kind: "bigGin" | "gin" | "knock" | "undercut" | "wall";
  pointsAwarded: number;
  winner: GinPlayer | null;
  knockerDW: number;
  defenderDW: number;
  layoffs: StdCard[];
  botMelds: StdCard[][];
  botDeadwood: StdCard[];
  playerMelds: StdCard[][];
  playerDeadwood: StdCard[];
}

export interface GinState {
  scores: Record<GinPlayer, number>;
  dealer: GinPlayer;
  turn: GinPlayer;
  phase: GinPhase;
  roundNumber: number;
  targetScore: number;

  stock: StdCard[];
  discard: StdCard[];
  hands: Record<GinPlayer, StdCard[]>;
  justTookFromDiscardId: string | null;
  firstOfferPassedBy: GinPlayer[];
  sortMode: "rank" | "suit" | "meld";

  roundSummary: GinRoundSummary | null;
  winner: GinPlayer | null;
  log: LogEntryLike[];
  nextLogId: number;
}

export const GIN_TARGET = 100;
const SUIT_ORDER: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };

export function deadwoodValue(card: StdCard): number {
  return Math.min(10, card.rank);
}

export function otherGinPlayer(p: GinPlayer): GinPlayer {
  return p === "player" ? "bot" : "player";
}

function pushLog(
  state: GinState,
  message: string,
  tone: LogEntryLike["tone"],
  badge?: string,
): void {
  state.log.unshift({
    id: state.nextLogId++,
    message,
    tone,
    badge,
  });
  if (state.log.length > 32) state.log.length = 32;
}

// =====================================================================
// Exact Backtracking Optimal Meld Solver (minimizes deadwood points)
// =====================================================================

export function solveMelds(cards: StdCard[]): MeldSolution {
  const n = cards.length;
  if (n === 0) return { melds: [], deadwoodCards: [], deadwoodPoints: 0 };

  const idToIdx = new Map<string, number>();
  cards.forEach((c, i) => idToIdx.set(c.id, i));

  // Enumerate all candidate melds as bitmasks + card lists
  const candidates: Array<{ mask: number; cards: StdCard[]; pts: number }> = [];

  // 1. Sets (3 or 4 of a kind)
  const byRank = new Map<number, StdCard[]>();
  for (const c of cards) {
    const list = byRank.get(c.rank) ?? [];
    list.push(c);
    byRank.set(c.rank, list);
  }
  for (const group of byRank.values()) {
    if (group.length >= 3) {
      if (group.length === 3) {
        let mask = 0;
        let pts = 0;
        for (const c of group) {
          mask |= 1 << idToIdx.get(c.id)!;
          pts += deadwoodValue(c);
        }
        candidates.push({ mask, cards: group.slice(), pts });
      } else {
        // 4 of a kind: 1 four-card set + 4 three-card subsets
        let allMask = 0;
        let allPts = 0;
        for (const c of group) {
          allMask |= 1 << idToIdx.get(c.id)!;
          allPts += deadwoodValue(c);
        }
        candidates.push({ mask: allMask, cards: group.slice(), pts: allPts });
        for (let skip = 0; skip < 4; skip++) {
          const sub = group.filter((_, idx) => idx !== skip);
          let m = 0;
          let p = 0;
          for (const c of sub) {
            m |= 1 << idToIdx.get(c.id)!;
            p += deadwoodValue(c);
          }
          candidates.push({ mask: m, cards: sub, pts: p });
        }
      }
    }
  }

  // 2. Runs (3+ consecutive ranks of the same suit, Ace is low only)
  const bySuit = new Map<Suit, StdCard[]>();
  for (const c of cards) {
    const list = bySuit.get(c.suit) ?? [];
    list.push(c);
    bySuit.set(c.suit, list);
  }
  for (const group of bySuit.values()) {
    const sorted = group.slice().sort((a, b) => a.rank - b.rank);
    for (let start = 0; start < sorted.length; start++) {
      const run: StdCard[] = [sorted[start]];
      for (let end = start + 1; end < sorted.length; end++) {
        if (sorted[end].rank === run[run.length - 1].rank + 1) {
          run.push(sorted[end]);
          if (run.length >= 3) {
            let mask = 0;
            let pts = 0;
            for (const c of run) {
              mask |= 1 << idToIdx.get(c.id)!;
              pts += deadwoodValue(c);
            }
            candidates.push({ mask, cards: run.slice(), pts });
          }
        } else {
          break;
        }
      }
    }
  }

  const totalPts = cards.reduce((s, c) => s + deadwoodValue(c), 0);
  let bestSavedPts = 0;
  let bestMeldedCount = 0;
  let bestChosen: StdCard[][] = [];

  const chosen: StdCard[][] = [];
  const search = (idx: number, usedMask: number, savedPts: number, meldedCount: number) => {
    if (
      savedPts > bestSavedPts ||
      (savedPts === bestSavedPts && meldedCount > bestMeldedCount)
    ) {
      bestSavedPts = savedPts;
      bestMeldedCount = meldedCount;
      bestChosen = chosen.slice();
    }
    for (let i = idx; i < candidates.length; i++) {
      const cand = candidates[i];
      if ((usedMask & cand.mask) !== 0) continue;
      chosen.push(cand.cards);
      search(i + 1, usedMask | cand.mask, savedPts + cand.pts, meldedCount + cand.cards.length);
      chosen.pop();
    }
  };
  search(0, 0, 0, 0);

  const meldedIds = new Set<string>();
  for (const m of bestChosen) {
    for (const c of m) meldedIds.add(c.id);
  }
  const deadwoodCards = cards.filter((c) => !meldedIds.has(c.id));
  return {
    melds: bestChosen,
    deadwoodCards,
    deadwoodPoints: totalPts - bestSavedPts,
  };
}

export function computeLayoffs(
  knockerMelds: StdCard[][],
  defenderDeadwood: StdCard[],
): { layoffs: StdCard[]; remainingDeadwood: StdCard[] } {
  const melds = knockerMelds.map((m) => m.slice());
  let remaining = defenderDeadwood.slice();
  const layoffs: StdCard[] = [];

  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < remaining.length; i++) {
      const card = remaining[i];
      let laid = false;
      for (const meld of melds) {
        const isSet = meld.every((c) => c.rank === meld[0].rank);
        if (isSet) {
          if (meld.length < 4 && card.rank === meld[0].rank) {
            meld.push(card);
            laid = true;
            break;
          }
        } else {
          // Run
          const sorted = meld.slice().sort((a, b) => a.rank - b.rank);
          if (
            card.suit === sorted[0].suit &&
            (card.rank === sorted[0].rank - 1 ||
              card.rank === sorted[sorted.length - 1].rank + 1)
          ) {
            meld.push(card);
            laid = true;
            break;
          }
        }
      }
      if (laid) {
        layoffs.push(card);
        remaining.splice(i, 1);
        changed = true;
        break;
      }
    }
  }

  return { layoffs, remainingDeadwood: remaining };
}

export function sortGinHand(
  hand: StdCard[],
  mode: GinState["sortMode"],
): StdCard[] {
  if (mode === "rank") {
    return hand.slice().sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    });
  }
  if (mode === "suit") {
    return hand.slice().sort((a, b) => {
      if (a.suit !== b.suit) return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
      return a.rank - b.rank;
    });
  }
  // Group by optimal melds first, then deadwood sorted by rank
  const sol = solveMelds(hand);
  const melded = sol.melds.flatMap((m) =>
    m.slice().sort((a, b) => a.rank - b.rank),
  );
  const dw = sol.deadwoodCards.slice().sort((a, b) => a.rank - b.rank);
  return [...melded, ...dw];
}

export function createGinGame(firstDealer: GinPlayer = "bot"): GinState {
  const state: GinState = {
    scores: { player: 0, bot: 0 },
    dealer: firstDealer,
    turn: "player",
    phase: "firstOffer",
    roundNumber: 0,
    targetScore: GIN_TARGET,
    stock: [],
    discard: [],
    hands: { player: [], bot: [] },
    justTookFromDiscardId: null,
    firstOfferPassedBy: [],
    sortMode: "meld",
    roundSummary: null,
    winner: null,
    log: [],
    nextLogId: 1,
  };
  dealNextGinHand(state, true);
  return state;
}

export function dealNextGinHand(state: GinState, keepDealer = false): void {
  if (state.winner) return;
  if (!keepDealer) state.dealer = otherGinPlayer(state.dealer);
  state.roundNumber++;
  const deck = createStandard52Deck(false);

  const pHand = deck.splice(0, 10);
  const bHand = deck.splice(0, 10);
  const upcard = deck.pop()!;

  state.hands = {
    player: sortGinHand(pHand, state.sortMode),
    bot: sortGinHand(bHand, "meld"),
  };
  state.discard = [upcard];
  state.stock = deck;
  state.justTookFromDiscardId = null;
  state.firstOfferPassedBy = [];
  state.roundSummary = null;
  state.phase = "firstOffer";
  state.turn = otherGinPlayer(state.dealer); // non-dealer gets first look at upcard

  pushLog(
    state,
    `--- Hand #${state.roundNumber} (${state.dealer === "player" ? "Your Deal" : "Bot's Deal"}). Upcard: ${stdCardName(upcard)} ---`,
    "system",
  );
}

export function handleFirstOfferDecision(
  state: GinState,
  who: GinPlayer,
  takeUpcard: boolean,
): boolean {
  if (state.phase !== "firstOffer" || state.turn !== who) return false;
  const label = who === "player" ? "You" : "Bot";

  if (takeUpcard) {
    const up = state.discard.pop();
    if (!up) return false;
    state.hands[who].push(up);
    if (who === "player") {
      state.hands.player = sortGinHand(state.hands.player, state.sortMode);
    }
    state.justTookFromDiscardId = up.id;
    state.phase = "discard";
    pushLog(state, `${label} took opening upcard ${stdCardName(up)}.`, who);
    return true;
  }

  state.firstOfferPassedBy.push(who);
  pushLog(state, `${label} passed opening upcard.`, who);

  if (state.firstOfferPassedBy.length === 1) {
    state.turn = otherGinPlayer(who);
    return true;
  }

  // Both passed -> non-dealer draws from stock to start regular play
  state.turn = otherGinPlayer(state.dealer);
  state.phase = "draw";
  return true;
}

export function drawGinCard(
  state: GinState,
  who: GinPlayer,
  source: "stock" | "discard",
): StdCard | null {
  if (state.phase !== "draw" || state.turn !== who) return null;
  const label = who === "player" ? "You" : "Bot";

  let card: StdCard | undefined;
  if (source === "stock") {
    if (state.stock.length === 0) return null;
    card = state.stock.pop()!;
    state.justTookFromDiscardId = null;
    pushLog(state, `${label} drew from stock.`, who);
  } else {
    if (state.discard.length === 0) return null;
    card = state.discard.pop()!;
    state.justTookFromDiscardId = card.id;
    pushLog(state, `${label} took ${stdCardName(card)} from discard.`, who);
  }

  state.hands[who].push(card);
  if (who === "player") {
    state.hands.player = sortGinHand(state.hands.player, state.sortMode);
  }
  state.phase = "discard";
  return card;
}

export function canDiscardCard(state: GinState, who: GinPlayer, cardId: string): boolean {
  if (state.phase !== "discard" || state.turn !== who) return false;
  if (cardId === state.justTookFromDiscardId) return false;
  return state.hands[who].some((c) => c.id === cardId);
}

export function discardGinCard(
  state: GinState,
  who: GinPlayer,
  cardId: string,
): boolean {
  if (!canDiscardCard(state, who, cardId)) return false;
  const hand = state.hands[who];
  const idx = hand.findIndex((c) => c.id === cardId);
  const card = hand.splice(idx, 1)[0];
  state.discard.push(card);
  state.justTookFromDiscardId = null;

  const label = who === "player" ? "You" : "Bot";
  pushLog(state, `${label} discarded ${stdCardName(card)}.`, who);

  // Dead stock (wall) when only 2 stock cards remain after a discard
  if (state.stock.length <= 2) {
    const pSol = solveMelds(state.hands.player);
    const bSol = solveMelds(state.hands.bot);
    state.roundSummary = {
      knocker: null,
      kind: "wall",
      pointsAwarded: 0,
      winner: null,
      knockerDW: pSol.deadwoodPoints,
      defenderDW: bSol.deadwoodPoints,
      layoffs: [],
      botMelds: bSol.melds,
      botDeadwood: bSol.deadwoodCards,
      playerMelds: pSol.melds,
      playerDeadwood: pSol.deadwoodCards,
    };
    state.phase = "roundOver";
    pushLog(state, "Stock exhausted (2 left) — round ends in a draw.", "system");
    return true;
  }

  state.turn = otherGinPlayer(who);
  state.phase = "draw";
  return true;
}

export function canKnockWithDiscard(
  state: GinState,
  who: GinPlayer,
  discardCardId: string,
): { allowed: boolean; isGin: boolean; deadwood: number } {
  if (!canDiscardCard(state, who, discardCardId)) {
    return { allowed: false, isGin: false, deadwood: 999 };
  }
  const remaining = state.hands[who].filter((c) => c.id !== discardCardId);
  const sol = solveMelds(remaining);
  return {
    allowed: sol.deadwoodPoints <= 10,
    isGin: sol.deadwoodPoints === 0,
    deadwood: sol.deadwoodPoints,
  };
}

export function canBigGin(state: GinState, who: GinPlayer): boolean {
  if (state.phase !== "discard" || state.turn !== who) return false;
  if (state.hands[who].length !== 11) return false;
  return solveMelds(state.hands[who]).deadwoodPoints === 0;
}

export function declareBigGin(state: GinState, who: GinPlayer): boolean {
  if (!canBigGin(state, who)) return false;
  const def = otherGinPlayer(who);
  const kSol = solveMelds(state.hands[who]);
  const dSol = solveMelds(state.hands[def]);
  const pts = 31 + dSol.deadwoodPoints;

  state.scores[who] += pts;
  state.justTookFromDiscardId = null;
  state.roundSummary = {
    knocker: who,
    kind: "bigGin",
    pointsAwarded: pts,
    winner: who,
    knockerDW: 0,
    defenderDW: dSol.deadwoodPoints,
    layoffs: [],
    botMelds: who === "bot" ? kSol.melds : dSol.melds,
    botDeadwood: who === "bot" ? [] : dSol.deadwoodCards,
    playerMelds: who === "player" ? kSol.melds : dSol.melds,
    playerDeadwood: who === "player" ? [] : dSol.deadwoodCards,
  };
  pushLog(
    state,
    `${who === "player" ? "You" : "Bot"} declared BIG GIN! (+31 + ${dSol.deadwoodPoints} = +${pts})`,
    who,
    `+${pts}`,
  );
  finalizeGinRound(state);
  return true;
}

export function knockWithDiscard(
  state: GinState,
  who: GinPlayer,
  discardCardId: string,
): boolean {
  const check = canKnockWithDiscard(state, who, discardCardId);
  if (!check.allowed) return false;

  const hand = state.hands[who];
  const idx = hand.findIndex((c) => c.id === discardCardId);
  const knockedCard = hand.splice(idx, 1)[0];
  state.discard.push(knockedCard);
  state.justTookFromDiscardId = null;

  const def = otherGinPlayer(who);
  const kSol = solveMelds(state.hands[who]);
  const dSol = solveMelds(state.hands[def]);

  let layoffs: StdCard[] = [];
  let defDW = dSol.deadwoodPoints;
  let remainingDefCards = dSol.deadwoodCards;

  if (!check.isGin) {
    const laid = computeLayoffs(kSol.melds, dSol.deadwoodCards);
    layoffs = laid.layoffs;
    remainingDefCards = laid.remainingDeadwood;
    defDW = remainingDefCards.reduce((s, c) => s + deadwoodValue(c), 0);
  }

  let kind: GinRoundSummary["kind"];
  let winner: GinPlayer;
  let pts: number;

  if (check.isGin) {
    kind = "gin";
    winner = who;
    pts = 25 + defDW;
    pushLog(
      state,
      `${who === "player" ? "You" : "Bot"} got GIN (discarding ${stdCardName(knockedCard)}) for +${pts}!`,
      who,
      `+${pts}`,
    );
  } else if (defDW <= kSol.deadwoodPoints) {
    kind = "undercut";
    winner = def;
    pts = 25 + (kSol.deadwoodPoints - defDW);
    pushLog(
      state,
      `${def === "player" ? "You" : "Bot"} UNDERCUT ${who === "player" ? "you" : "Bot"} (${defDW} vs ${kSol.deadwoodPoints}) for +${pts}!`,
      def,
      `+${pts}`,
    );
  } else {
    kind = "knock";
    winner = who;
    pts = defDW - kSol.deadwoodPoints;
    pushLog(
      state,
      `${who === "player" ? "You" : "Bot"} knocked (${kSol.deadwoodPoints} vs ${defDW}) for +${pts}.`,
      who,
      `+${pts}`,
    );
  }

  state.scores[winner] += pts;
  state.roundSummary = {
    knocker: who,
    kind,
    pointsAwarded: pts,
    winner,
    knockerDW: kSol.deadwoodPoints,
    defenderDW: defDW,
    layoffs,
    botMelds: who === "bot" ? kSol.melds : dSol.melds,
    botDeadwood: who === "bot" ? kSol.deadwoodCards : remainingDefCards,
    playerMelds: who === "player" ? kSol.melds : dSol.melds,
    playerDeadwood: who === "player" ? kSol.deadwoodCards : remainingDefCards,
  };

  finalizeGinRound(state);
  return true;
}

function finalizeGinRound(state: GinState): void {
  if (state.scores.player >= state.targetScore) {
    state.winner = "player";
    state.phase = "gameOver";
    pushLog(state, `Match complete! You win ${state.scores.player}–${state.scores.bot}!`, "system");
  } else if (state.scores.bot >= state.targetScore) {
    state.winner = "bot";
    state.phase = "gameOver";
    pushLog(state, `Match complete! Bot wins ${state.scores.bot}–${state.scores.player}.`, "system");
  } else {
    state.phase = "roundOver";
  }
}

// =====================================================================
// Gin Bot AI
// =====================================================================

function nearMeldPotential(deadwood: StdCard[]): number {
  let bonus = 0;
  for (let i = 0; i < deadwood.length; i++) {
    for (let j = i + 1; j < deadwood.length; j++) {
      const a = deadwood[i];
      const b = deadwood[j];
      if (a.rank === b.rank) bonus += 4;
      if (a.suit === b.suit && Math.abs(a.rank - b.rank) <= 2) {
        bonus += Math.abs(a.rank - b.rank) === 1 ? 3.5 : 1.5;
      }
    }
  }
  return bonus;
}

export function chooseBotGinDraw(state: GinState): "stock" | "discard" {
  const top = state.discard[state.discard.length - 1];
  if (!top) return "stock";

  const curSol = solveMelds(state.hands.bot);
  const testHand = [...state.hands.bot, top];

  // Evaluate best 10-card keep if we take top discard (excluding discarding top itself)
  let bestAfterTakeDW = Infinity;
  let bestKeepScore = -Infinity;
  for (const cand of state.hands.bot) {
    const rest = testHand.filter((c) => c.id !== cand.id);
    const sol = solveMelds(rest);
    if (sol.deadwoodPoints < bestAfterTakeDW) {
      bestAfterTakeDW = sol.deadwoodPoints;
    }
    const val = -sol.deadwoodPoints + nearMeldPotential(sol.deadwoodCards);
    if (val > bestKeepScore) bestKeepScore = val;
  }

  // Take discard if it enables instant Gin/Knock or meaningfully lowers deadwood / completes meld
  if (bestAfterTakeDW === 0) return "discard";
  if (bestAfterTakeDW <= curSol.deadwoodPoints - 4) return "discard";
  if (bestAfterTakeDW < curSol.deadwoodPoints && solveMelds(testHand).melds.length > curSol.melds.length) {
    return "discard";
  }
  const curScore = -curSol.deadwoodPoints + nearMeldPotential(curSol.deadwoodCards);
  if (bestKeepScore >= curScore + 4) return "discard";
  return "stock";
}

export function chooseBotFirstOffer(state: GinState): boolean {
  return chooseBotGinDraw(state) === "discard";
}

export function chooseBotGinDiscardOrKnock(state: GinState): {
  action: "bigGin" | "knock" | "discard";
  cardId?: string;
} {
  if (canBigGin(state, "bot")) {
    return { action: "bigGin" };
  }

  const legalDiscards = state.hands.bot.filter((c) => canDiscardCard(state, "bot", c.id));
  let bestCard = legalDiscards[0];
  let bestDW = Infinity;
  let bestScore = -Infinity;

  for (const disc of legalDiscards) {
    const rest = state.hands.bot.filter((c) => c.id !== disc.id);
    const sol = solveMelds(rest);
    const score = -sol.deadwoodPoints + nearMeldPotential(sol.deadwoodCards);
    if (sol.deadwoodPoints < bestDW || (sol.deadwoodPoints === bestDW && score > bestScore)) {
      bestDW = sol.deadwoodPoints;
      bestScore = score;
      bestCard = disc;
    } else if (score > bestScore && sol.deadwoodPoints <= 10) {
      bestScore = score;
    }
  }

  if (bestDW === 0) {
    return { action: "knock", cardId: bestCard.id };
  }
  if (bestDW <= 5 || (bestDW <= 10 && state.stock.length <= 16)) {
    return { action: "knock", cardId: bestCard.id };
  }

  // Pick discard maximizing keep potential
  let bestKeepCard = legalDiscards[0];
  let maxKeep = -Infinity;
  for (const disc of legalDiscards) {
    const rest = state.hands.bot.filter((c) => c.id !== disc.id);
    const sol = solveMelds(rest);
    const score = -sol.deadwoodPoints + nearMeldPotential(sol.deadwoodCards) * 0.85;
    if (score > maxKeep) {
      maxKeep = score;
      bestKeepCard = disc;
    }
  }
  return { action: "discard", cardId: bestKeepCard.id };
}
