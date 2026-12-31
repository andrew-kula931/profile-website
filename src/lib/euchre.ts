import {
  type LogEntryLike,
  type StdCard,
  type Suit,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  SUITS,
  shuffleCards,
  stdCardName,
} from "./card_utils";

export type EuchreTeam = "us" | "them";
export type EuchrePhase =
  | "bid1"
  | "bid2"
  | "dealerDiscard"
  | "play"
  | "trickWait"
  | "handOver"
  | "gameOver";

export interface EuchreSeat {
  id: string;
  name: string;
  team: EuchreTeam;
  isBot: boolean;
  hand: StdCard[];
}

export interface EuchreTrickPlay {
  seatIdx: number;
  card: StdCard;
}

export interface EuchreState {
  seats: EuchreSeat[]; // 0: You (us), 1: West (them), 2: North (us), 3: East (them)
  scores: Record<EuchreTeam, number>;
  tricks: Record<EuchreTeam, number>;
  targetScore: number;
  handNumber: number;
  dealerIdx: number;
  turnIdx: number;
  phase: EuchrePhase;

  upcard: StdCard | null;
  upcardFaceUp: boolean;
  kitty: StdCard[];
  bidsPassedCount: number;

  trump: Suit | null;
  makerIdx: number;
  makerTeam: EuchreTeam | null;
  goingAlone: boolean;
  sittingOutIdx: number; // -1 if all 4 play

  trickNumber: number; // 0..4
  trick: EuchreTrickPlay[];
  lastCompletedTrick: EuchreTrickPlay[];
  lastTrickWinnerIdx: number;
  lastHandResult: string;
  winnerTeam: EuchreTeam | null;
  log: LogEntryLike[];
  nextLogId: number;
}

export const EUCHRE_TARGET = 10;
const SEAT_NAMES = ["You", "West", "North (Partner)", "East"];

function pushLog(
  state: EuchreState,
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

export function partnerSuit(suit: Suit): Suit {
  if (suit === "S") return "C";
  if (suit === "C") return "S";
  if (suit === "H") return "D";
  return "H";
}

export function teamOfSeat(idx: number): EuchreTeam {
  return idx % 2 === 0 ? "us" : "them";
}

export function partnerOfSeat(idx: number): number {
  return (idx + 2) % 4;
}

export function effectiveSuit(card: StdCard, trump: Suit | null): Suit {
  if (trump && card.rank === 11 && card.suit === partnerSuit(trump)) {
    return trump;
  }
  return card.suit;
}

export function cardPower(
  card: StdCard,
  trump: Suit,
  ledSuit: Suit,
): number {
  if (card.rank === 11 && card.suit === trump) return 100; // Right Bower
  if (card.rank === 11 && card.suit === partnerSuit(trump)) return 99; // Left Bower
  if (card.suit === trump) return 80 + card.rank;
  if (effectiveSuit(card, trump) === ledSuit) return 40 + card.rank;
  return card.rank;
}

function sortEuchreHand(cards: StdCard[], trump: Suit | null): StdCard[] {
  const suitOrder: Record<Suit, number> = { S: 0, H: 1, C: 2, D: 3 };
  return cards.slice().sort((a, b) => {
    const sa = effectiveSuit(a, trump);
    const sb = effectiveSuit(b, trump);
    if (trump) {
      if (sa === trump && sb !== trump) return -1;
      if (sb === trump && sa !== trump) return 1;
      if (sa === trump && sb === trump) {
        return cardPower(b, trump, trump) - cardPower(a, trump, trump);
      }
    }
    if (sa !== sb) return suitOrder[sa] - suitOrder[sb];
    return b.rank - a.rank;
  });
}

export function createEuchreDeck(): StdCard[] {
  const ranks = [9, 10, 11, 12, 13, 14];
  const deck: StdCard[] = [];
  for (const suit of SUITS) {
    for (const rank of ranks) {
      const lbl =
        rank === 14 ? "A" : rank === 13 ? "K" : rank === 12 ? "Q" : rank === 11 ? "J" : String(rank);
      deck.push({ id: `${lbl}${suit}`, suit, rank });
    }
  }
  return shuffleCards(deck);
}

export function createEuchreGame(): EuchreState {
  const seats: EuchreSeat[] = SEAT_NAMES.map((name, i) => ({
    id: i === 0 ? "player" : `bot-${i}`,
    name,
    team: teamOfSeat(i),
    isBot: i !== 0,
    hand: [],
  }));

  const state: EuchreState = {
    seats,
    scores: { us: 0, them: 0 },
    tricks: { us: 0, them: 0 },
    targetScore: EUCHRE_TARGET,
    handNumber: 0,
    dealerIdx: 3, // advances to 0 (You) or 1
    turnIdx: 0,
    phase: "bid1",
    upcard: null,
    upcardFaceUp: true,
    kitty: [],
    bidsPassedCount: 0,
    trump: null,
    makerIdx: -1,
    makerTeam: null,
    goingAlone: false,
    sittingOutIdx: -1,
    trickNumber: 0,
    trick: [],
    lastCompletedTrick: [],
    lastTrickWinnerIdx: -1,
    lastHandResult: "",
    winnerTeam: null,
    log: [],
    nextLogId: 1,
  };
  dealNextEuchreHand(state);
  return state;
}

export function dealNextEuchreHand(state: EuchreState): void {
  if (state.winnerTeam) return;
  state.dealerIdx = (state.dealerIdx + 1) % 4;
  state.handNumber++;
  state.tricks = { us: 0, them: 0 };
  state.bidsPassedCount = 0;
  state.trump = null;
  state.makerIdx = -1;
  state.makerTeam = null;
  state.goingAlone = false;
  state.sittingOutIdx = -1;
  state.trickNumber = 0;
  state.trick = [];
  state.lastCompletedTrick = [];
  state.lastTrickWinnerIdx = -1;
  state.lastHandResult = "";

  const deck = createEuchreDeck();
  for (let i = 0; i < 4; i++) {
    state.seats[i].hand = sortEuchreHand(deck.splice(0, 5), null);
  }
  state.upcard = deck.shift()!;
  state.upcardFaceUp = true;
  state.kitty = deck;
  state.phase = "bid1";
  state.turnIdx = (state.dealerIdx + 1) % 4;

  pushLog(
    state,
    `--- Hand #${state.handNumber} (${state.seats[state.dealerIdx].name} deals). Upcard: ${stdCardName(state.upcard)} ---`,
    "system",
  );
}

function nextActivePlaySeat(state: EuchreState, fromIdx: number): number {
  for (let step = 1; step <= 4; step++) {
    const idx = (fromIdx + step) % 4;
    if (idx !== state.sittingOutIdx) return idx;
  }
  return 0;
}

function beginPlayPhase(state: EuchreState): void {
  for (let i = 0; i < 4; i++) {
    state.seats[i].hand = sortEuchreHand(state.seats[i].hand, state.trump);
  }
  state.phase = "play";
  state.trickNumber = 0;
  state.trick = [];
  state.turnIdx = nextActivePlaySeat(state, state.dealerIdx);
}

export function orderUpTrump(
  state: EuchreState,
  seatIdx: number,
  alone = false,
): boolean {
  if (state.phase !== "bid1" || state.turnIdx !== seatIdx || !state.upcard) return false;
  const trump = state.upcard.suit;
  state.trump = trump;
  state.makerIdx = seatIdx;
  state.makerTeam = teamOfSeat(seatIdx);
  state.goingAlone = alone;
  state.sittingOutIdx = alone ? partnerOfSeat(seatIdx) : -1;

  const caller = state.seats[seatIdx].name;
  pushLog(
    state,
    `${caller} ordered up ${SUIT_NAMES[trump]} (${SUIT_SYMBOLS[trump]})${alone ? " ALONE!" : "."}`,
    teamOfSeat(seatIdx) === "us" ? "player" : "bot",
  );

  // Dealer picks up the upcard and must discard 1 card
  const dealer = state.seats[state.dealerIdx];
  dealer.hand = sortEuchreHand([...dealer.hand, state.upcard], trump);
  state.upcard = null;
  state.upcardFaceUp = false;

  if (dealer.isBot) {
    const discId = chooseBotDealerDiscard(dealer.hand, trump);
    const idx = dealer.hand.findIndex((c) => c.id === discId);
    if (idx >= 0) dealer.hand.splice(idx, 1);
    beginPlayPhase(state);
  } else {
    state.phase = "dealerDiscard";
    state.turnIdx = state.dealerIdx;
  }
  return true;
}

export function submitDealerDiscard(state: EuchreState, cardId: string): boolean {
  if (state.phase !== "dealerDiscard") return false;
  const dealer = state.seats[state.dealerIdx];
  const idx = dealer.hand.findIndex((c) => c.id === cardId);
  if (idx === -1) return false;
  dealer.hand.splice(idx, 1);
  beginPlayPhase(state);
  return true;
}

export function passBid(state: EuchreState, seatIdx: number): boolean {
  if (state.turnIdx !== seatIdx) return false;

  if (state.phase === "bid1") {
    state.bidsPassedCount++;
    pushLog(state, `${state.seats[seatIdx].name} passed.`, teamOfSeat(seatIdx) === "us" ? "player" : "bot");
    if (state.bidsPassedCount >= 4) {
      state.phase = "bid2";
      state.upcardFaceUp = false;
      state.bidsPassedCount = 0;
      state.turnIdx = (state.dealerIdx + 1) % 4;
      pushLog(state, "All passed — Round 2 bidding (open suits).", "system");
    } else {
      state.turnIdx = (seatIdx + 1) % 4;
    }
    return true;
  }

  if (state.phase === "bid2") {
    // Stick the dealer: dealer cannot pass in Round 2
    if (seatIdx === state.dealerIdx) return false;
    state.bidsPassedCount++;
    pushLog(state, `${state.seats[seatIdx].name} passed.`, teamOfSeat(seatIdx) === "us" ? "player" : "bot");
    state.turnIdx = (seatIdx + 1) % 4;
    return true;
  }

  return false;
}

export function getAllowedRound2Suits(state: EuchreState): Suit[] {
  const turnedDown = state.upcard?.suit;
  return SUITS.filter((s) => s !== turnedDown);
}

export function callTrumpRound2(
  state: EuchreState,
  seatIdx: number,
  suit: Suit,
  alone = false,
): boolean {
  if (state.phase !== "bid2" || state.turnIdx !== seatIdx) return false;
  if (!getAllowedRound2Suits(state).includes(suit)) return false;

  state.trump = suit;
  state.makerIdx = seatIdx;
  state.makerTeam = teamOfSeat(seatIdx);
  state.goingAlone = alone;
  state.sittingOutIdx = alone ? partnerOfSeat(seatIdx) : -1;
  state.upcard = null;

  pushLog(
    state,
    `${state.seats[seatIdx].name} named ${SUIT_NAMES[suit]} (${SUIT_SYMBOLS[suit]}) trump${alone ? " ALONE!" : "."}`,
    teamOfSeat(seatIdx) === "us" ? "player" : "bot",
  );
  beginPlayPhase(state);
  return true;
}

export function getPlayableEuchreCardIds(
  state: EuchreState,
  seatIdx: number,
): string[] {
  if (state.phase !== "play" || state.turnIdx !== seatIdx || !state.trump) return [];
  const hand = state.seats[seatIdx].hand;
  if (state.trick.length === 0) return hand.map((c) => c.id);

  const ledSuit = effectiveSuit(state.trick[0].card, state.trump);
  const following = hand.filter((c) => effectiveSuit(c, state.trump!) === ledSuit);
  return following.length > 0 ? following.map((c) => c.id) : hand.map((c) => c.id);
}

export function playEuchreCard(
  state: EuchreState,
  seatIdx: number,
  cardId: string,
): { ok: boolean; trickComplete: boolean } {
  const playable = getPlayableEuchreCardIds(state, seatIdx);
  if (!playable.includes(cardId) || !state.trump) {
    return { ok: false, trickComplete: false };
  }

  const seat = state.seats[seatIdx];
  const idx = seat.hand.findIndex((c) => c.id === cardId);
  const card = seat.hand.splice(idx, 1)[0];
  state.trick.push({ seatIdx, card });

  const expectedCount = state.goingAlone ? 3 : 4;
  if (state.trick.length < expectedCount) {
    state.turnIdx = nextActivePlaySeat(state, seatIdx);
    return { ok: true, trickComplete: false };
  }

  // Trick complete
  const ledSuit = effectiveSuit(state.trick[0].card, state.trump);
  let winPlay = state.trick[0];
  let bestPow = cardPower(winPlay.card, state.trump, ledSuit);
  for (let i = 1; i < state.trick.length; i++) {
    const p = state.trick[i];
    const pow = cardPower(p.card, state.trump, ledSuit);
    if (pow > bestPow) {
      bestPow = pow;
      winPlay = p;
    }
  }

  const winnerIdx = winPlay.seatIdx;
  const winTeam = teamOfSeat(winnerIdx);
  state.tricks[winTeam]++;
  state.lastCompletedTrick = state.trick.slice();
  state.lastTrickWinnerIdx = winnerIdx;
  state.phase = "trickWait";
  state.turnIdx = winnerIdx;

  pushLog(
    state,
    `${state.seats[winnerIdx].name} won the trick with ${stdCardName(winPlay.card)}.`,
    winTeam === "us" ? "player" : "bot",
  );
  return { ok: true, trickComplete: true };
}

export function resolveEuchreTrick(state: EuchreState): void {
  if (state.phase !== "trickWait") return;
  state.trick = [];
  state.trickNumber++;

  if (state.trickNumber < 5) {
    state.phase = "play";
    state.turnIdx = state.lastTrickWinnerIdx;
    return;
  }

  // Hand complete -> score makers vs defenders
  const makerTeam = state.makerTeam!;
  const defTeam: EuchreTeam = makerTeam === "us" ? "them" : "us";
  const makerTricks = state.tricks[makerTeam];
  const makerLabel = makerTeam === "us" ? "Your team" : "Opponents";
  const defLabel = defTeam === "us" ? "Your team" : "Opponents";

  let awardedTeam: EuchreTeam;
  let pts: number;
  let summary: string;

  if (makerTricks === 5) {
    awardedTeam = makerTeam;
    pts = state.goingAlone ? 4 : 2;
    summary = `${makerLabel} swept all 5 tricks (${state.goingAlone ? "Lone March +4" : "March +2"})!`;
  } else if (makerTricks >= 3) {
    awardedTeam = makerTeam;
    pts = 1;
    summary = `${makerLabel} took ${makerTricks}/5 tricks (+1).`;
  } else {
    awardedTeam = defTeam;
    pts = 2;
    summary = `EUCHRE! ${defLabel} stopped the makers (+2)!`;
  }

  state.scores[awardedTeam] += pts;
  state.lastHandResult = summary;
  pushLog(state, summary, awardedTeam === "us" ? "player" : "bot", `+${pts}`);

  if (state.scores[awardedTeam] >= state.targetScore) {
    state.winnerTeam = awardedTeam;
    state.phase = "gameOver";
    pushLog(
      state,
      `Game Over! ${awardedTeam === "us" ? "You & North" : "West & East"} win ${state.scores.us}–${state.scores.them}!`,
      "system",
    );
  } else {
    state.phase = "handOver";
  }
}

// =====================================================================
// Bot AI (Bidding, Dealer Discard, Trick Play)
// =====================================================================

function evaluateTrumpStrength(hand: StdCard[], trump: Suit): number {
  let score = 0;
  const offSuits = new Set<Suit>();
  for (const c of hand) {
    const es = effectiveSuit(c, trump);
    if (es === trump) {
      if (c.rank === 11 && c.suit === trump) score += 3.5;
      else if (c.rank === 11) score += 3.0;
      else if (c.rank === 14) score += 2.2;
      else if (c.rank === 13) score += 1.7;
      else if (c.rank === 12) score += 1.4;
      else score += 1.0;
    } else {
      offSuits.add(es);
      if (c.rank === 14) score += 1.05;
      else if (c.rank === 13) score += 0.4;
    }
  }
  if (offSuits.size <= 1) score += 1.2; // strong 2-suited hand
  return score;
}

export function chooseBotDealerDiscard(hand: StdCard[], trump: Suit): string {
  const candidates = hand.filter((c) => effectiveSuit(c, trump) !== trump);
  const pool = candidates.length > 0 ? candidates : hand;

  // Prefer dropping lowest card in a singleton off-suit to create a trump void
  const counts = new Map<Suit, number>();
  for (const c of pool) {
    const s = effectiveSuit(c, trump);
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return pool
    .slice()
    .sort((a, b) => {
      const ca = counts.get(effectiveSuit(a, trump)) ?? 9;
      const cb = counts.get(effectiveSuit(b, trump)) ?? 9;
      const sa = a.rank + (ca === 1 && a.rank < 14 ? -4 : 0);
      const sb = b.rank + (cb === 1 && b.rank < 14 ? -4 : 0);
      return sa - sb;
    })[0].id;
}

export function chooseBotBid1(
  state: EuchreState,
  seatIdx: number,
): { orderUp: boolean; alone: boolean } {
  const hand = state.seats[seatIdx].hand;
  const trump = state.upcard!.suit;
  let score = evaluateTrumpStrength(hand, trump);

  const dealerIsAlly = teamOfSeat(state.dealerIdx) === teamOfSeat(seatIdx);
  const upPow = cardPower(state.upcard!, trump, trump);
  if (dealerIsAlly) {
    score += upPow >= 99 ? 1.8 : 0.9;
  } else {
    score -= upPow >= 99 ? 1.2 : 0.4;
  }

  if (score >= 9.0) return { orderUp: true, alone: true };
  if (score >= 5.6) return { orderUp: true, alone: false };
  return { orderUp: false, alone: false };
}

export function chooseBotBid2(
  state: EuchreState,
  seatIdx: number,
): { suit: Suit | null; alone: boolean } {
  const hand = state.seats[seatIdx].hand;
  const allowed = getAllowedRound2Suits(state);

  let bestSuit = allowed[0];
  let bestScore = -Infinity;
  for (const s of allowed) {
    const sc = evaluateTrumpStrength(hand, s);
    if (sc > bestScore) {
      bestScore = sc;
      bestSuit = s;
    }
  }

  const mustCall = seatIdx === state.dealerIdx; // Stick the Dealer
  if (mustCall || bestScore >= 5.4) {
    return { suit: bestSuit, alone: bestScore >= 8.8 };
  }
  return { suit: null, alone: false };
}

export function chooseBotEuchrePlay(state: EuchreState, seatIdx: number): string {
  const trump = state.trump!;
  const playableIds = getPlayableEuchreCardIds(state, seatIdx);
  const hand = state.seats[seatIdx].hand;
  const playable = hand.filter((c) => playableIds.includes(c.id));
  if (playable.length === 1) return playable[0].id;

  // Leading
  if (state.trick.length === 0) {
    // Lead Right Bower if maker with >= 2 trumps, else off-suit Ace, else strongest card
    const right = playable.find((c) => c.rank === 11 && c.suit === trump);
    const trumpCount = playable.filter((c) => effectiveSuit(c, trump) === trump).length;
    if (right && teamOfSeat(seatIdx) === state.makerTeam && trumpCount >= 2) {
      return right.id;
    }
    const offAce = playable.find((c) => c.rank === 14 && effectiveSuit(c, trump) !== trump);
    if (offAce) return offAce.id;
    return playable
      .slice()
      .sort((a, b) => cardPower(b, trump, effectiveSuit(b, trump)) - cardPower(a, trump, effectiveSuit(a, trump)))[0].id;
  }

  const ledSuit = effectiveSuit(state.trick[0].card, trump);
  let curWin = state.trick[0];
  let curBestPow = cardPower(curWin.card, trump, ledSuit);
  for (let i = 1; i < state.trick.length; i++) {
    const p = state.trick[i];
    const pow = cardPower(p.card, trump, ledSuit);
    if (pow > curBestPow) {
      curBestPow = pow;
      curWin = p;
    }
  }

  const partnerWinning = teamOfSeat(curWin.seatIdx) === teamOfSeat(seatIdx);
  const sortedAsc = playable
    .slice()
    .sort((a, b) => cardPower(a, trump, ledSuit) - cardPower(b, trump, ledSuit));

  if (partnerWinning && curBestPow >= 53) {
    // Partner already holds Ace of led suit or a trump -> play lowest legal card
    return sortedAsc[0].id;
  }

  // Try winning with the cheapest beating card
  const winners = sortedAsc.filter((c) => cardPower(c, trump, ledSuit) > curBestPow);
  if (winners.length > 0 && !partnerWinning) {
    return winners[0].id;
  }

  // Otherwise dump lowest non-trump card
  return sortedAsc[0].id;
}
