import {
  type LogEntryLike,
  type StdCard,
  type Suit,
  createStandard52Deck,
  stdCardName,
} from "./card_utils";

export type PassDirection = "left" | "right" | "across" | "hold";
export type HeartsPhase = "pass" | "play" | "trickWait" | "roundOver" | "gameOver";

export interface HeartsSeat {
  id: string;
  name: string;
  isBot: boolean;
  hand: StdCard[];
  roundPoints: number;
  totalScore: number;
  tricksWon: number;
  lastPassedOut?: StdCard[];
}

export interface TrickPlay {
  seatIdx: number;
  card: StdCard;
}

export interface HeartsState {
  seats: HeartsSeat[]; // 0: You, 1: West, 2: North, 3: East
  roundNumber: number;
  passDirection: PassDirection;
  phase: HeartsPhase;
  turnIdx: number;
  trickNumber: number; // 0..12
  trick: TrickPlay[];
  lastCompletedTrick: TrickPlay[];
  lastTrickWinnerIdx: number;
  heartsBroken: boolean;
  qSpadesPlayed: boolean;
  targetScore: number;
  moonShooterIdx: number | null;
  winnerIndices: number[];
  log: LogEntryLike[];
  nextLogId: number;
}

export const HEARTS_TARGET = 100;
const SEAT_NAMES = ["You", "West", "North", "East"];
const SUIT_ORDER: Record<Suit, number> = { C: 0, D: 1, S: 2, H: 3 };

function sortHeartsHand(cards: StdCard[]): StdCard[] {
  return cards.slice().sort((a, b) => {
    if (a.suit !== b.suit) return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    return a.rank - b.rank;
  });
}

function pushLog(
  state: HeartsState,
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

export function passDirForRound(roundNum: number): PassDirection {
  const mod = roundNum % 4;
  if (mod === 1) return "left";
  if (mod === 2) return "right";
  if (mod === 3) return "across";
  return "hold";
}

export function passOffsetForDir(dir: PassDirection): number {
  if (dir === "left") return 1;
  if (dir === "right") return 3;
  if (dir === "across") return 2;
  return 0;
}

export function cardHeartPoints(card: StdCard): number {
  if (card.suit === "H") return 1;
  if (card.suit === "S" && card.rank === 12) return 13;
  return 0;
}

export function createHeartsGame(): HeartsState {
  const seats: HeartsSeat[] = SEAT_NAMES.map((name, i) => ({
    id: i === 0 ? "player" : `bot-${i}`,
    name,
    isBot: i !== 0,
    hand: [],
    roundPoints: 0,
    totalScore: 0,
    tricksWon: 0,
  }));

  const state: HeartsState = {
    seats,
    roundNumber: 0,
    passDirection: "left",
    phase: "pass",
    turnIdx: 0,
    trickNumber: 0,
    trick: [],
    lastCompletedTrick: [],
    lastTrickWinnerIdx: -1,
    heartsBroken: false,
    qSpadesPlayed: false,
    targetScore: HEARTS_TARGET,
    moonShooterIdx: null,
    winnerIndices: [],
    log: [],
    nextLogId: 1,
  };
  startNextHeartsRound(state);
  return state;
}

export function startNextHeartsRound(state: HeartsState): void {
  if (state.phase === "gameOver") return;
  state.roundNumber++;
  state.passDirection = passDirForRound(state.roundNumber);
  state.trickNumber = 0;
  state.trick = [];
  state.lastCompletedTrick = [];
  state.lastTrickWinnerIdx = -1;
  state.heartsBroken = false;
  state.qSpadesPlayed = false;
  state.moonShooterIdx = null;

  const deck = createStandard52Deck(true);
  for (let i = 0; i < 4; i++) {
    state.seats[i].hand = sortHeartsHand(deck.splice(0, 13));
    state.seats[i].roundPoints = 0;
    state.seats[i].tricksWon = 0;
  }

  if (state.passDirection === "hold") {
    state.phase = "play";
    state.turnIdx = findTwoOfClubsOwner(state);
    pushLog(
      state,
      `--- Round #${state.roundNumber} (Hold — no pass). ${state.seats[state.turnIdx].name} leads 2♣ ---`,
      "system",
    );
  } else {
    state.phase = "pass";
    state.turnIdx = 0;
    const dirLabel =
      state.passDirection === "left"
        ? "Pass 3 Left (to West)"
        : state.passDirection === "right"
          ? "Pass 3 Right (to East)"
          : "Pass 3 Across (to North)";
    pushLog(state, `--- Round #${state.roundNumber} (${dirLabel}) ---`, "system");
  }
}

function findTwoOfClubsOwner(state: HeartsState): number {
  for (let i = 0; i < 4; i++) {
    if (state.seats[i].hand.some((c) => c.id === "2C")) return i;
  }
  return 0;
}

export function chooseBotPassCards(hand: StdCard[]): [string, string, string] {
  const counts: Record<Suit, number> = { C: 0, D: 0, S: 0, H: 0 };
  for (const c of hand) counts[c.suit]++;

  const scored = hand
    .map((c) => {
      let danger = 0;
      if (c.suit === "S" && c.rank === 12) danger += 100; // Queen of Spades
      else if (c.suit === "S" && c.rank >= 13 && counts.S <= 3) danger += 85; // A/K spades
      else if (c.suit === "H") danger += 30 + c.rank * 3;
      else danger += c.rank * 2.2;

      // Encourage voiding short minor suits (not if clubs with only 2C)
      if (c.suit !== "S" && counts[c.suit] <= 2) danger += 12;
      if (c.id === "2C") danger -= 25; // keeping 2C gives safe trick 1 control
      return { id: c.id, danger };
    })
    .sort((a, b) => b.danger - a.danger);

  return [scored[0].id, scored[1].id, scored[2].id];
}

export function submitHeartsPass(
  state: HeartsState,
  playerCardIds: [string, string, string],
): boolean {
  if (state.phase !== "pass" || state.passDirection === "hold") return false;
  if (new Set(playerCardIds).size !== 3) return false;

  const pHand = state.seats[0].hand;
  if (!playerCardIds.every((id) => pHand.some((c) => c.id === id))) return false;

  const offset = passOffsetForDir(state.passDirection);
  const chosenIds: string[][] = [
    playerCardIds.slice(),
    chooseBotPassCards(state.seats[1].hand),
    chooseBotPassCards(state.seats[2].hand),
    chooseBotPassCards(state.seats[3].hand),
  ];

  const outgoing: StdCard[][] = [[], [], [], []];
  for (let i = 0; i < 4; i++) {
    const idSet = new Set(chosenIds[i]);
    outgoing[i] = state.seats[i].hand.filter((c) => idSet.has(c.id));
    state.seats[i].hand = state.seats[i].hand.filter((c) => !idSet.has(c.id));
  }

  for (let i = 0; i < 4; i++) {
    const recipient = (i + offset) % 4;
    state.seats[recipient].hand = sortHeartsHand([
      ...state.seats[recipient].hand,
      ...outgoing[i],
    ]);
  }

  state.phase = "play";
  state.turnIdx = findTwoOfClubsOwner(state);
  pushLog(
    state,
    `Passed 3 cards ${state.passDirection}. ${state.seats[state.turnIdx].name} leads 2♣.`,
    "system",
  );
  return true;
}

export function getPlayableHeartsCardIds(
  state: HeartsState,
  seatIdx: number,
): string[] {
  if (state.phase !== "play" || state.turnIdx !== seatIdx) return [];
  const hand = state.seats[seatIdx].hand;
  if (hand.length === 0) return [];

  // Trick 1, first lead: must play 2 of Clubs
  if (state.trickNumber === 0 && state.trick.length === 0) {
    const twoC = hand.find((c) => c.id === "2C");
    return twoC ? [twoC.id] : hand.map((c) => c.id);
  }

  // Leading subsequent tricks
  if (state.trick.length === 0) {
    if (state.heartsBroken) return hand.map((c) => c.id);
    const nonHearts = hand.filter((c) => c.suit !== "H");
    return nonHearts.length > 0 ? nonHearts.map((c) => c.id) : hand.map((c) => c.id);
  }

  // Following suit
  const ledSuit = state.trick[0].card.suit;
  const matching = hand.filter((c) => c.suit === ledSuit);
  if (matching.length > 0) {
    return matching.map((c) => c.id);
  }

  // Void on trick 1: cannot dump Hearts or Queen of Spades unless forced
  if (state.trickNumber === 0) {
    const safe = hand.filter((c) => cardHeartPoints(c) === 0);
    return safe.length > 0 ? safe.map((c) => c.id) : hand.map((c) => c.id);
  }

  return hand.map((c) => c.id);
}

export function playHeartsCard(
  state: HeartsState,
  seatIdx: number,
  cardId: string,
): { ok: boolean; trickComplete: boolean } {
  const playable = getPlayableHeartsCardIds(state, seatIdx);
  if (!playable.includes(cardId)) return { ok: false, trickComplete: false };

  const seat = state.seats[seatIdx];
  const idx = seat.hand.findIndex((c) => c.id === cardId);
  const card = seat.hand.splice(idx, 1)[0];

  if (card.suit === "H") state.heartsBroken = true;
  if (card.id === "QS") state.qSpadesPlayed = true;

  state.trick.push({ seatIdx, card });

  if (state.trick.length < 4) {
    state.turnIdx = (seatIdx + 1) % 4;
    return { ok: true, trickComplete: false };
  }

  // Trick complete: highest card matching led suit wins
  const ledSuit = state.trick[0].card.suit;
  let winPlay = state.trick[0];
  let trickPts = 0;
  for (const play of state.trick) {
    trickPts += cardHeartPoints(play.card);
    if (play.card.suit === ledSuit && play.card.rank > winPlay.card.rank) {
      winPlay = play;
    }
  }

  const winnerIdx = winPlay.seatIdx;
  const winner = state.seats[winnerIdx];
  winner.roundPoints += trickPts;
  winner.tricksWon++;

  state.lastCompletedTrick = state.trick.slice();
  state.lastTrickWinnerIdx = winnerIdx;
  state.phase = "trickWait";
  state.turnIdx = winnerIdx;

  pushLog(
    state,
    `${winner.name} took the trick with ${stdCardName(winPlay.card)}${trickPts > 0 ? ` (+${trickPts} pts)` : ""}.`,
    winnerIdx === 0 ? "player" : "bot",
    trickPts > 0 ? `+${trickPts}` : undefined,
  );

  return { ok: true, trickComplete: true };
}

export function resolveCompletedTrick(state: HeartsState): void {
  if (state.phase !== "trickWait") return;
  state.trick = [];
  state.trickNumber++;

  if (state.trickNumber < 13) {
    state.phase = "play";
    state.turnIdx = state.lastTrickWinnerIdx;
    return;
  }

  // End of round — check Shoot the Moon!
  const moonIdx = state.seats.findIndex((s) => s.roundPoints === 26);
  state.moonShooterIdx = moonIdx >= 0 ? moonIdx : null;

  if (moonIdx >= 0) {
    for (let i = 0; i < 4; i++) {
      state.seats[i].roundPoints = i === moonIdx ? 0 : 26;
    }
    pushLog(
      state,
      `${state.seats[moonIdx].name} SHOT THE MOON! Everyone else takes +26!`,
      moonIdx === 0 ? "player" : "bot",
      "MOON",
    );
  }

  for (const s of state.seats) {
    s.totalScore += s.roundPoints;
  }

  const maxScore = Math.max(...state.seats.map((s) => s.totalScore));
  if (maxScore >= state.targetScore) {
    const minScore = Math.min(...state.seats.map((s) => s.totalScore));
    state.winnerIndices = state.seats
      .map((s, idx) => (s.totalScore === minScore ? idx : -1))
      .filter((idx) => idx >= 0);
    state.phase = "gameOver";
    const names = state.winnerIndices.map((i) => state.seats[i].name).join(" & ");
    pushLog(state, `Game Over! ${names} win with ${minScore} points!`, "system");
  } else {
    state.phase = "roundOver";
  }
}

export function chooseBotHeartsCard(state: HeartsState, seatIdx: number): string {
  const playableIds = getPlayableHeartsCardIds(state, seatIdx);
  const hand = state.seats[seatIdx].hand;
  const playable = hand.filter((c) => playableIds.includes(c.id));
  if (playable.length === 1) return playable[0].id;

  // Detect if another player has >= 14 round points (possible Moon threat)
  const moonThreat = state.seats.some((s, i) => i !== seatIdx && s.roundPoints >= 14);

  // Leading
  if (state.trick.length === 0) {
    const sorted = playable.slice().sort((a, b) => a.rank - b.rank);
    // Avoid leading Queen, King, Ace of Spades if QS not yet played and bot lacks safe low spades
    const safeLeads = sorted.filter(
      (c) => !(c.suit === "S" && c.rank >= 12 && !state.qSpadesPlayed),
    );
    const pool = safeLeads.length > 0 ? safeLeads : sorted;
    return pool[0].id;
  }

  const ledSuit = state.trick[0].card.suit;
  const following = playable.every((c) => c.suit === ledSuit);

  if (following) {
    let highestLed = 0;
    let pointsInTrick = 0;
    for (const p of state.trick) {
      pointsInTrick += cardHeartPoints(p.card);
      if (p.card.suit === ledSuit && p.card.rank > highestLed) {
        highestLed = p.card.rank;
      }
    }

    const under = playable.filter((c) => c.rank < highestLed).sort((a, b) => b.rank - a.rank);
    const over = playable.filter((c) => c.rank > highestLed).sort((a, b) => a.rank - b.rank);

    // On spades: avoid playing Q♠ unless someone already played A♠ or K♠
    if (ledSuit === "S") {
      if (highestLed >= 13) {
        const qs = playable.find((c) => c.id === "QS");
        if (qs) return qs.id;
      }
      if (under.length > 0) return under[0].id;
      const nonQs = over.filter((c) => c.id !== "QS");
      return nonQs.length > 0 ? nonQs[0].id : over[0].id;
    }

    // Last seat & 0 points in trick (and no moon threat): dump highest non-QS card cleanly
    if (state.trick.length === 3 && pointsInTrick === 0 && !moonThreat) {
      return over.length > 0 ? over[over.length - 1].id : under[0].id;
    }

    // Otherwise duck underneath highest played card!
    if (under.length > 0) return under[0].id;
    return state.trick.length === 3 ? over[over.length - 1].id : over[0].id;
  }

  // Void in led suit! Dump Queen of Spades -> high Hearts -> high Spades -> high other cards
  const qs = playable.find((c) => c.id === "QS");
  if (qs) return qs.id;

  const hearts = playable.filter((c) => c.suit === "H").sort((a, b) => b.rank - a.rank);
  if (hearts.length > 0 && !moonThreat) return hearts[0].id;

  const highSpades = playable
    .filter((c) => c.suit === "S" && c.rank >= 13)
    .sort((a, b) => b.rank - a.rank);
  if (highSpades.length > 0) return highSpades[0].id;

  return playable.slice().sort((a, b) => b.rank - a.rank)[0].id;
}
