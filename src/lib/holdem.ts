export type Suit = "S" | "H" | "D" | "C";
export type Street = "idle" | "preflop" | "flop" | "turn" | "river" | "showdown";
export type BotStyle = "tight" | "balanced" | "aggressive" | "calling";
export type PlayerActionType = "fold" | "check" | "call" | "bet" | "raise" | "allin";

export interface PokerCard {
  id: string;
  suit: Suit;
  rank: number; // 2..14 (14 = Ace)
}

export interface HandRank {
  category: number; // 0 = High Card .. 9 = Royal Flush
  name: string;
  tiebreak: number[]; // descending comparison vector
  bestCards: PokerCard[]; // the 5 cards forming this hand
}

export interface PlayerSeat {
  id: string;
  name: string;
  isBot: boolean;
  style?: BotStyle;
  chips: number;
  hole: PokerCard[];
  streetBet: number;
  totalBet: number; // total committed in current hand (for side pots)
  folded: boolean;
  allIn: boolean;
  actedThisStreet: boolean;
  lastActionLabel: string;
  revealed: boolean;
  winningsLastHand: number;
  bestHandLastHand: HandRank | null;
}

export interface PotSlice {
  amount: number;
  eligibleIds: string[];
}

export interface ActionLogEntry {
  id: number;
  actor: string;
  isPlayer: boolean;
  isSystem: boolean;
  message: string;
}

export interface HoldemState {
  seats: PlayerSeat[];
  deck: PokerCard[];
  community: PokerCard[];
  street: Street;
  dealerIdx: number;
  sbIdx: number;
  bbIdx: number;
  actionIdx: number; // seat index currently to act (-1 if none)
  currentBet: number;
  lastRaiseSize: number;
  smallBlind: number;
  bigBlind: number;
  startingStack: number;
  handNumber: number;
  pots: PotSlice[];
  winners: Array<{ seatId: string; name: string; amount: number; handName: string }>;
  log: ActionLogEntry[];
  nextLogId: number;
  pendingBotCount: number; // 1..5 applied cleanly between hands
  handsWonByPlayer: number;
  biggestPotWon: number;
}

export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canBetOrRaise: boolean;
  isRaise: boolean;
  minTotalBet: number; // minimum total streetBet for a legal bet/raise
  maxTotalBet: number; // player's all-in total streetBet
  potSize: number;
}

export const SUITS: Suit[] = ["S", "H", "D", "C"];
export const SUIT_SYMBOLS: Record<Suit, string> = {
  S: "♠",
  H: "♥",
  D: "♦",
  C: "♣",
};
export const MIN_BOTS = 1;
export const MAX_BOTS = 5;
export const DEFAULT_SB = 10;
export const DEFAULT_BB = 20;
export const DEFAULT_STACK = 1000;

const BOT_POOL: Array<{ name: string; style: BotStyle }> = [
  { name: "Vex", style: "balanced" },
  { name: "Ordis", style: "tight" },
  { name: "Nora", style: "aggressive" },
  { name: "Teshin", style: "calling" },
  { name: "Clem", style: "aggressive" },
];

const RANK_FILE: Record<number, string> = {
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
};

const RANK_WORD_PLURAL: Record<number, string> = {
  2: "2s",
  3: "3s",
  4: "4s",
  5: "5s",
  6: "6s",
  7: "7s",
  8: "8s",
  9: "9s",
  10: "10s",
  11: "Jacks",
  12: "Queens",
  13: "Kings",
  14: "Aces",
};

const RANK_WORD_SINGULAR: Record<number, string> = {
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "Jack",
  12: "Queen",
  13: "King",
  14: "Ace",
};

export function cardImageFile(card: PokerCard): string {
  return `${RANK_FILE[card.rank]}${card.suit}.png`;
}

export function cardName(card: PokerCard): string {
  return `${RANK_FILE[card.rank]}${SUIT_SYMBOLS[card.suit]}`;
}

export function formatChips(amount: number): string {
  return `$${Math.max(0, Math.floor(amount)).toLocaleString("en-US")}`;
}

function randomInt(max: number): number {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % max;
  }
  return Math.floor(Math.random() * max);
}

export function createShuffledDeck(): PokerCard[] {
  const deck: PokerCard[] = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank++) {
      deck.push({ id: `${RANK_FILE[rank]}${suit}`, suit, rank });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function pushLog(
  state: HoldemState,
  actor: string,
  message: string,
  options: { isPlayer?: boolean; isSystem?: boolean } = {},
): void {
  state.log.unshift({
    id: state.nextLogId++,
    actor,
    isPlayer: Boolean(options.isPlayer),
    isSystem: Boolean(options.isSystem),
    message,
  });
  if (state.log.length > 40) {
    state.log.length = 40;
  }
}

function makeBotSeat(index: number, stack: number): PlayerSeat {
  const template = BOT_POOL[index % BOT_POOL.length];
  return {
    id: `bot-${index}`,
    name: template.name,
    isBot: true,
    style: template.style,
    chips: stack,
    hole: [],
    streetBet: 0,
    totalBet: 0,
    folded: false,
    allIn: false,
    actedThisStreet: false,
    lastActionLabel: "",
    revealed: false,
    winningsLastHand: 0,
    bestHandLastHand: null,
  };
}

export function createHoldemState(
  botCount = 3,
  smallBlind = DEFAULT_SB,
  bigBlind = DEFAULT_BB,
  startingStack = DEFAULT_STACK,
): HoldemState {
  const clampedBots = Math.max(MIN_BOTS, Math.min(MAX_BOTS, Math.floor(botCount)));
  const playerSeat: PlayerSeat = {
    id: "player",
    name: "You",
    isBot: false,
    chips: startingStack,
    hole: [],
    streetBet: 0,
    totalBet: 0,
    folded: false,
    allIn: false,
    actedThisStreet: false,
    lastActionLabel: "",
    revealed: true,
    winningsLastHand: 0,
    bestHandLastHand: null,
  };
  const bots = Array.from({ length: clampedBots }, (_, i) =>
    makeBotSeat(i, startingStack),
  );

  const state: HoldemState = {
    seats: [playerSeat, ...bots],
    deck: [],
    community: [],
    street: "idle",
    dealerIdx: 0,
    sbIdx: 0,
    bbIdx: 1,
    actionIdx: -1,
    currentBet: 0,
    lastRaiseSize: bigBlind,
    smallBlind,
    bigBlind,
    startingStack,
    handNumber: 0,
    pots: [],
    winners: [],
    log: [],
    nextLogId: 1,
    pendingBotCount: clampedBots,
    handsWonByPlayer: 0,
    biggestPotWon: 0,
  };

  pushLog(state, "Table", `Seated with ${clampedBots} bot${clampedBots === 1 ? "" : "s"}. Blinds ${formatChips(smallBlind)}/${formatChips(bigBlind)}.`, {
    isSystem: true,
  });
  return state;
}

export function setDesiredBotCount(state: HoldemState, count: number): number {
  const clamped = Math.max(MIN_BOTS, Math.min(MAX_BOTS, Math.floor(count)));
  state.pendingBotCount = clamped;

  // Apply immediately when between hands
  if (state.street === "idle" || state.street === "showdown") {
    applyPendingBotCount(state);
  }
  return clamped;
}

function applyPendingBotCount(state: HoldemState): void {
  const currentBots = state.seats.filter((s) => s.isBot);
  const target = Math.max(MIN_BOTS, Math.min(MAX_BOTS, state.pendingBotCount));
  if (currentBots.length === target) return;

  const player = state.seats.find((s) => !s.isBot)!;
  if (currentBots.length < target) {
    const nextBots = currentBots.slice();
    for (let i = currentBots.length; i < target; i++) {
      nextBots.push(makeBotSeat(i, state.startingStack));
    }
    state.seats = [player, ...nextBots];
  } else {
    state.seats = [player, ...currentBots.slice(0, target)];
  }
  state.dealerIdx = state.dealerIdx % state.seats.length;
  pushLog(
    state,
    "Table",
    `Table updated to ${target} bot${target === 1 ? "" : "s"} (${state.seats.length} players).`,
    { isSystem: true },
  );
}

export function rebuyPlayer(state: HoldemState): boolean {
  const player = state.seats.find((s) => !s.isBot);
  if (!player || player.chips > 0) return false;
  player.chips = state.startingStack;
  pushLog(state, "You", `Rebought for ${formatChips(state.startingStack)}.`, {
    isPlayer: true,
  });
  return true;
}

export function totalPot(state: HoldemState): number {
  return state.seats.reduce((sum, s) => sum + s.totalBet, 0);
}

export function computePots(seats: PlayerSeat[]): PotSlice[] {
  const levels = Array.from(
    new Set(seats.filter((s) => s.totalBet > 0).map((s) => s.totalBet)),
  ).sort((a, b) => a - b);

  const pots: PotSlice[] = [];
  let prev = 0;
  for (const level of levels) {
    const slice = level - prev;
    let amount = 0;
    const eligibleIds: string[] = [];
    for (const s of seats) {
      if (s.totalBet >= level) {
        amount += slice;
        if (!s.folded) eligibleIds.push(s.id);
      } else if (s.totalBet > prev) {
        amount += s.totalBet - prev;
      }
    }
    if (amount > 0 && eligibleIds.length > 0) {
      const prevPot = pots[pots.length - 1];
      if (
        prevPot &&
        prevPot.eligibleIds.length === eligibleIds.length &&
        prevPot.eligibleIds.every((id, idx) => id === eligibleIds[idx])
      ) {
        prevPot.amount += amount;
      } else {
        pots.push({ amount, eligibleIds });
      }
    } else if (amount > 0 && pots.length > 0) {
      // Uncalled/dead excess merges into previous eligible pot or stays tracked
      pots[pots.length - 1].amount += amount;
    }
    prev = level;
  }
  return pots;
}

function nextActiveSeat(
  seats: PlayerSeat[],
  fromIdx: number,
  predicate: (s: PlayerSeat) => boolean,
): number {
  const n = seats.length;
  for (let step = 1; step <= n; step++) {
    const idx = (fromIdx + step) % n;
    if (predicate(seats[idx])) return idx;
  }
  return -1;
}

function commitChips(seat: PlayerSeat, amount: number): number {
  const actual = Math.max(0, Math.min(amount, seat.chips));
  seat.chips -= actual;
  seat.streetBet += actual;
  seat.totalBet += actual;
  if (seat.chips === 0) {
    seat.allIn = true;
  }
  return actual;
}

export function startNewHand(state: HoldemState): { ok: boolean; reason?: string } {
  applyPendingBotCount(state);

  // Auto-rebuy busted bots so the table stays lively
  for (const s of state.seats) {
    if (s.isBot && s.chips <= 0) {
      s.chips = state.startingStack;
      pushLog(state, s.name, `${s.name} rebought for ${formatChips(state.startingStack)}.`, {
        isSystem: true,
      });
    }
  }

  const player = state.seats.find((s) => !s.isBot)!;
  if (player.chips <= 0) {
    return { ok: false, reason: "rebuy-needed" };
  }

  state.handNumber++;
  state.deck = createShuffledDeck();
  state.community = [];
  state.pots = [];
  state.winners = [];
  state.currentBet = 0;
  state.lastRaiseSize = state.bigBlind;

  for (const s of state.seats) {
    s.hole = [];
    s.streetBet = 0;
    s.totalBet = 0;
    s.folded = s.chips <= 0;
    s.allIn = false;
    s.actedThisStreet = false;
    s.lastActionLabel = "";
    s.revealed = !s.isBot;
    s.winningsLastHand = 0;
    s.bestHandLastHand = null;
  }

  const activeCount = state.seats.filter((s) => !s.folded).length;
  if (activeCount < 2) {
    return { ok: false, reason: "not-enough-players" };
  }

  // Advance dealer button to next seat with chips
  state.dealerIdx =
    state.handNumber === 1
      ? 0
      : nextActiveSeat(state.seats, state.dealerIdx, (s) => !s.folded);

  // Standard heads-up vs multi-way blinds
  if (activeCount === 2) {
    state.sbIdx = state.dealerIdx;
    state.bbIdx = nextActiveSeat(state.seats, state.sbIdx, (s) => !s.folded);
  } else {
    state.sbIdx = nextActiveSeat(state.seats, state.dealerIdx, (s) => !s.folded);
    state.bbIdx = nextActiveSeat(state.seats, state.sbIdx, (s) => !s.folded);
  }

  // Post blinds
  const sbSeat = state.seats[state.sbIdx];
  const sbPaid = commitChips(sbSeat, state.smallBlind);
  sbSeat.lastActionLabel = `SB ${formatChips(sbPaid)}`;

  const bbSeat = state.seats[state.bbIdx];
  const bbPaid = commitChips(bbSeat, state.bigBlind);
  bbSeat.lastActionLabel = `BB ${formatChips(bbPaid)}`;

  state.currentBet = Math.max(sbPaid, bbPaid, state.bigBlind);

  // Deal 2 hole cards clockwise starting left of dealer
  for (let round = 0; round < 2; round++) {
    let idx = state.dealerIdx;
    for (let i = 0; i < state.seats.length; i++) {
      idx = (idx + 1) % state.seats.length;
      if (!state.seats[idx].folded) {
        state.seats[idx].hole.push(state.deck.pop()!);
      }
    }
  }

  state.street = "preflop";
  state.pots = computePots(state.seats);

  // Pre-flop first to act: SB (dealer) in heads-up, or UTG (left of BB) in multi-way
  const firstIdx =
    activeCount === 2
      ? nextActiveSeat(state.seats, state.bbIdx, (s) => !s.folded && !s.allIn)
      : nextActiveSeat(state.seats, state.bbIdx, (s) => !s.folded && !s.allIn);
  state.actionIdx = firstIdx;

  pushLog(
    state,
    "Table",
    `--- Hand #${state.handNumber} (${sbSeat.name} SB ${formatChips(sbPaid)}, ${bbSeat.name} BB ${formatChips(bbPaid)}) ---`,
    { isSystem: true },
  );

  // Edge case: someone posted blind all-in leaving <2 able to act
  if (state.actionIdx === -1 || shouldRunOutBoard(state)) {
    advanceStreetOrShowdown(state);
  }

  return { ok: true };
}

export function getLegalActions(
  state: HoldemState,
  seatIdx: number,
): LegalActions | null {
  if (
    state.street === "idle" ||
    state.street === "showdown" ||
    seatIdx !== state.actionIdx
  ) {
    return null;
  }
  const seat = state.seats[seatIdx];
  if (!seat || seat.folded || seat.allIn) return null;

  const toCall = Math.max(0, state.currentBet - seat.streetBet);
  const canCheck = toCall === 0;
  const canCall = toCall > 0;
  const callAmount = Math.min(toCall, seat.chips);
  const maxTotalBet = seat.streetBet + seat.chips;
  const isRaise = state.currentBet > 0;
  const minTotalBet = isRaise
    ? state.currentBet + state.lastRaiseSize
    : state.bigBlind;
  // A player can always go all-in even if below min-raise, as long as they have more than toCall
  const canBetOrRaise = maxTotalBet > state.currentBet;

  return {
    canFold: toCall > 0,
    canCheck,
    canCall,
    callAmount,
    canBetOrRaise,
    isRaise,
    minTotalBet: Math.min(minTotalBet, maxTotalBet),
    maxTotalBet,
    potSize: totalPot(state),
  };
}

function shouldRunOutBoard(state: HoldemState): boolean {
  const remaining = state.seats.filter((s) => !s.folded);
  if (remaining.length <= 1) return true;
  const ableToAct = remaining.filter((s) => !s.allIn);
  if (ableToAct.length === 0) return true;
  if (ableToAct.length === 1) {
    const only = ableToAct[0];
    if (only.streetBet >= state.currentBet) return true;
  }
  return false;
}

function isBettingRoundComplete(state: HoldemState): boolean {
  const remaining = state.seats.filter((s) => !s.folded);
  if (remaining.length <= 1) return true;
  const ableToAct = remaining.filter((s) => !s.allIn);
  if (ableToAct.length === 0) return true;
  return ableToAct.every(
    (s) => s.actedThisStreet && s.streetBet === state.currentBet,
  );
}

function advanceStreetOrShowdown(state: HoldemState): void {
  const remaining = state.seats.filter((s) => !s.folded);

  // Everyone else folded -> instant win without revealing hole cards
  if (remaining.length === 1) {
    const winner = remaining[0];
    const pot = totalPot(state);
    winner.chips += pot;
    winner.winningsLastHand = pot;
    state.street = "showdown";
    state.actionIdx = -1;
    state.pots = [{ amount: pot, eligibleIds: [winner.id] }];
    state.winners = [
      {
        seatId: winner.id,
        name: winner.name,
        amount: pot,
        handName: "Uncontested",
      },
    ];
    if (!winner.isBot) {
      state.handsWonByPlayer++;
      if (pot > state.biggestPotWon) state.biggestPotWon = pot;
    }
    pushLog(state, winner.name, `${winner.name} wins ${formatChips(pot)} (everyone folded).`, {
      isPlayer: !winner.isBot,
    });
    return;
  }

  // Deal next community cards
  if (state.street === "preflop") {
    state.deck.pop(); // burn
    state.community.push(state.deck.pop()!, state.deck.pop()!, state.deck.pop()!);
    state.street = "flop";
    pushLog(
      state,
      "Table",
      `Flop: ${state.community.slice(0, 3).map(cardName).join(" ")}`,
      { isSystem: true },
    );
  } else if (state.street === "flop") {
    state.deck.pop(); // burn
    state.community.push(state.deck.pop()!);
    state.street = "turn";
    pushLog(state, "Table", `Turn: ${cardName(state.community[3])}`, { isSystem: true });
  } else if (state.street === "turn") {
    state.deck.pop(); // burn
    state.community.push(state.deck.pop()!);
    state.street = "river";
    pushLog(state, "Table", `River: ${cardName(state.community[4])}`, { isSystem: true });
  } else if (state.street === "river") {
    resolveShowdown(state);
    return;
  }

  // Reset per-street bets
  state.currentBet = 0;
  state.lastRaiseSize = state.bigBlind;
  for (const s of state.seats) {
    s.streetBet = 0;
    s.actedThisStreet = false;
    if (!s.folded && !s.allIn) {
      s.lastActionLabel = "";
    }
  }
  state.pots = computePots(state.seats);

  if (shouldRunOutBoard(state)) {
    // Reveal all active hands for dramatic all-in runout
    for (const s of state.seats) {
      if (!s.folded) s.revealed = true;
    }
    advanceStreetOrShowdown(state);
    return;
  }

  // Post-flop: first active player left of dealer acts first
  state.actionIdx = nextActiveSeat(
    state.seats,
    state.dealerIdx,
    (s) => !s.folded && !s.allIn,
  );
}

function resolveShowdown(state: HoldemState): void {
  state.street = "showdown";
  state.actionIdx = -1;
  state.pots = computePots(state.seats);

  const evals = new Map<string, HandRank>();
  for (const s of state.seats) {
    if (!s.folded) {
      s.revealed = true;
      const rank = evaluateBestHand([...s.hole, ...state.community]);
      s.bestHandLastHand = rank;
      evals.set(s.id, rank);
    }
  }

  const payouts = new Map<string, number>();
  for (const pot of state.pots) {
    const contenders = pot.eligibleIds
      .map((id) => state.seats.find((s) => s.id === id)!)
      .filter((s) => s && !s.folded);
    if (contenders.length === 0) continue;

    let bestRank: HandRank | null = null;
    let potWinners: PlayerSeat[] = [];

    for (const seat of contenders) {
      const r = evals.get(seat.id)!;
      if (!bestRank) {
        bestRank = r;
        potWinners = [seat];
      } else {
        const cmp = compareHandRanks(r, bestRank);
        if (cmp > 0) {
          bestRank = r;
          potWinners = [seat];
        } else if (cmp === 0) {
          potWinners.push(seat);
        }
      }
    }

    const share = Math.floor(pot.amount / potWinners.length);
    let remainder = pot.amount - share * potWinners.length;
    for (const w of potWinners) {
      const extra = remainder > 0 ? 1 : 0;
      remainder -= extra;
      const won = share + extra;
      w.chips += won;
      w.winningsLastHand += won;
      payouts.set(w.id, (payouts.get(w.id) ?? 0) + won);
    }
  }

  state.winners = [];
  for (const [seatId, amount] of payouts.entries()) {
    const seat = state.seats.find((s) => s.id === seatId)!;
    const handName = seat.bestHandLastHand?.name ?? "Best Hand";
    state.winners.push({ seatId, name: seat.name, amount, handName });
    if (!seat.isBot) {
      state.handsWonByPlayer++;
      if (amount > state.biggestPotWon) state.biggestPotWon = amount;
    }
    pushLog(
      state,
      seat.name,
      `${seat.name} wins ${formatChips(amount)} with ${handName}!`,
      { isPlayer: !seat.isBot },
    );
  }
}

export function applyPlayerAction(
  state: HoldemState,
  seatIdx: number,
  action: PlayerActionType,
  totalBetAmount?: number,
): boolean {
  const legal = getLegalActions(state, seatIdx);
  if (!legal) return false;

  const seat = state.seats[seatIdx];
  const isPlayer = !seat.isBot;

  if (action === "fold") {
    if (!legal.canFold) {
      // Auto-check instead of folding for free
      return applyPlayerAction(state, seatIdx, "check");
    }
    seat.folded = true;
    seat.actedThisStreet = true;
    seat.lastActionLabel = "Fold";
    pushLog(state, seat.name, `${seat.name} folded.`, { isPlayer });
  } else if (action === "check") {
    if (!legal.canCheck) return false;
    seat.actedThisStreet = true;
    seat.lastActionLabel = "Check";
    pushLog(state, seat.name, `${seat.name} checked.`, { isPlayer });
  } else if (action === "call") {
    if (!legal.canCall) return false;
    const paid = commitChips(seat, legal.callAmount);
    seat.actedThisStreet = true;
    seat.lastActionLabel = seat.allIn ? `All-In ${formatChips(seat.streetBet)}` : `Call ${formatChips(paid)}`;
    pushLog(
      state,
      seat.name,
      seat.allIn
        ? `${seat.name} called all-in (${formatChips(paid)}).`
        : `${seat.name} called ${formatChips(paid)}.`,
      { isPlayer },
    );
  } else if (action === "bet" || action === "raise" || action === "allin") {
    if (!legal.canBetOrRaise) return false;
    const targetTotal =
      action === "allin"
        ? legal.maxTotalBet
        : Math.max(
            legal.minTotalBet,
            Math.min(legal.maxTotalBet, Math.floor(totalBetAmount ?? legal.minTotalBet)),
          );
    const needed = Math.max(0, targetTotal - seat.streetBet);
    commitChips(seat, needed);
    const raiseSize = seat.streetBet - state.currentBet;
    const isFullRaise = raiseSize >= state.lastRaiseSize;

    const wasBet = state.currentBet === 0;
    if (seat.streetBet > state.currentBet) {
      state.currentBet = seat.streetBet;
    }
    if (isFullRaise) {
      state.lastRaiseSize = Math.max(state.bigBlind, raiseSize);
      // Re-open action for everyone else who can still act
      for (const s of state.seats) {
        if (s.id !== seat.id && !s.folded && !s.allIn) {
          s.actedThisStreet = false;
        }
      }
    }
    seat.actedThisStreet = true;

    if (seat.allIn) {
      seat.lastActionLabel = `All-In ${formatChips(seat.streetBet)}`;
      pushLog(state, seat.name, `${seat.name} went ALL-IN to ${formatChips(seat.streetBet)}!`, {
        isPlayer,
      });
    } else if (wasBet) {
      seat.lastActionLabel = `Bet ${formatChips(seat.streetBet)}`;
      pushLog(state, seat.name, `${seat.name} bet ${formatChips(seat.streetBet)}.`, { isPlayer });
    } else {
      seat.lastActionLabel = `Raise ${formatChips(seat.streetBet)}`;
      pushLog(state, seat.name, `${seat.name} raised to ${formatChips(seat.streetBet)}.`, {
        isPlayer,
      });
    }
  } else {
    return false;
  }

  state.pots = computePots(state.seats);

  if (isBettingRoundComplete(state)) {
    advanceStreetOrShowdown(state);
  } else {
    state.actionIdx = nextActiveSeat(
      state.seats,
      seatIdx,
      (s) => !s.folded && !s.allIn,
    );
    if (state.actionIdx === -1) {
      advanceStreetOrShowdown(state);
    }
  }

  return true;
}

// =====================================================================
// 7-Card Hand Evaluator (best 5-of-7, exact kickers & wheel straight)
// =====================================================================

function evaluateFiveCards(cards: PokerCard[]): HandRank {
  const sorted = cards.slice().sort((a, b) => b.rank - a.rank);
  const ranks = sorted.map((c) => c.rank);
  const suits = sorted.map((c) => c.suit);

  const isFlush = suits.every((s) => s === suits[0]);

  // Straight check (including A-5 wheel)
  const uniqueRanks = Array.from(new Set(ranks));
  let isStraight = false;
  let straightHigh = 0;
  if (uniqueRanks.length === 5) {
    if (uniqueRanks[0] - uniqueRanks[4] === 4) {
      isStraight = true;
      straightHigh = uniqueRanks[0];
    } else if (
      uniqueRanks[0] === 14 &&
      uniqueRanks[1] === 5 &&
      uniqueRanks[2] === 4 &&
      uniqueRanks[3] === 3 &&
      uniqueRanks[4] === 2
    ) {
      isStraight = true;
      straightHigh = 5;
    }
  }

  if (isStraight && isFlush) {
    if (straightHigh === 14) {
      return {
        category: 9,
        name: "Royal Flush",
        tiebreak: [14],
        bestCards: sorted,
      };
    }
    return {
      category: 8,
      name: `Straight Flush, ${RANK_WORD_SINGULAR[straightHigh]} High`,
      tiebreak: [straightHigh],
      bestCards: sorted,
    };
  }

  // Rank counts
  const counts = new Map<number, number>();
  for (const r of ranks) {
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  const groups = Array.from(counts.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return b[0] - a[0];
  });

  if (groups[0][1] === 4) {
    const quad = groups[0][0];
    const kicker = groups[1][0];
    return {
      category: 7,
      name: `Four of a Kind, ${RANK_WORD_PLURAL[quad]}`,
      tiebreak: [quad, kicker],
      bestCards: sorted,
    };
  }

  if (groups[0][1] === 3 && groups[1][1] === 2) {
    const trip = groups[0][0];
    const pair = groups[1][0];
    return {
      category: 6,
      name: `Full House, ${RANK_WORD_PLURAL[trip]} over ${RANK_WORD_PLURAL[pair]}`,
      tiebreak: [trip, pair],
      bestCards: sorted,
    };
  }

  if (isFlush) {
    return {
      category: 5,
      name: `Flush, ${RANK_WORD_SINGULAR[ranks[0]]} High`,
      tiebreak: ranks,
      bestCards: sorted,
    };
  }

  if (isStraight) {
    return {
      category: 4,
      name: `Straight, ${RANK_WORD_SINGULAR[straightHigh]} High`,
      tiebreak: [straightHigh],
      bestCards: sorted,
    };
  }

  if (groups[0][1] === 3) {
    const trip = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 3,
      name: `Three of a Kind, ${RANK_WORD_PLURAL[trip]}`,
      tiebreak: [trip, ...kickers],
      bestCards: sorted,
    };
  }

  if (groups[0][1] === 2 && groups[1][1] === 2) {
    const highPair = Math.max(groups[0][0], groups[1][0]);
    const lowPair = Math.min(groups[0][0], groups[1][0]);
    const kicker = groups[2][0];
    return {
      category: 2,
      name: `Two Pair, ${RANK_WORD_PLURAL[highPair]} & ${RANK_WORD_PLURAL[lowPair]}`,
      tiebreak: [highPair, lowPair, kicker],
      bestCards: sorted,
    };
  }

  if (groups[0][1] === 2) {
    const pair = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 1,
      name: `Pair of ${RANK_WORD_PLURAL[pair]}`,
      tiebreak: [pair, ...kickers],
      bestCards: sorted,
    };
  }

  return {
    category: 0,
    name: `High Card, ${RANK_WORD_SINGULAR[ranks[0]]}`,
    tiebreak: ranks,
    bestCards: sorted,
  };
}

export function compareHandRanks(a: HandRank, b: HandRank): number {
  if (a.category !== b.category) return a.category - b.category;
  const len = Math.max(a.tiebreak.length, b.tiebreak.length);
  for (let i = 0; i < len; i++) {
    const diff = (a.tiebreak[i] ?? 0) - (b.tiebreak[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function evaluateBestHand(cards: PokerCard[]): HandRank {
  if (cards.length < 5) {
    const sorted = cards.slice().sort((a, b) => b.rank - a.rank);
    const counts = new Map<number, number>();
    for (const c of sorted) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
    const pairs = Array.from(counts.entries()).filter(([, n]) => n >= 2);
    if (pairs.length > 0) {
      return {
        category: 1,
        name: `Pair of ${RANK_WORD_PLURAL[pairs[0][0]]}`,
        tiebreak: [pairs[0][0]],
        bestCards: sorted,
      };
    }
    return {
      category: 0,
      name: `High Card, ${RANK_WORD_SINGULAR[sorted[0]?.rank ?? 2]}`,
      tiebreak: sorted.map((c) => c.rank),
      bestCards: sorted,
    };
  }

  let best: HandRank | null = null;
  const n = cards.length;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const rank = evaluateFiveCards([
              cards[a],
              cards[b],
              cards[c],
              cards[d],
              cards[e],
            ]);
            if (!best || compareHandRanks(rank, best) > 0) {
              best = rank;
            }
          }
        }
      }
    }
  }
  return best!;
}

// =====================================================================
// Bot Decision Engine (pre-flop score + post-flop hand/draw strength)
// =====================================================================

function preflopStrength(hole: PokerCard[]): number {
  if (hole.length < 2) return 0.2;
  const [a, b] = hole.slice().sort((x, y) => y.rank - x.rank);
  const hi = a.rank;
  const lo = b.rank;
  const suited = a.suit === b.suit;
  const gap = hi - lo;

  let score = 0;
  if (hi === lo) {
    // Pocket pairs
    score = 0.52 + (hi - 2) * 0.04; // 22 ~ 0.52, AA ~ 1.0
  } else {
    score = (hi * 0.045 + lo * 0.025) - 0.14;
    if (suited) score += 0.09;
    if (gap === 1) score += 0.06;
    else if (gap === 2) score += 0.03;
    else if (gap >= 4) score -= 0.06;
    if (hi === 14 && lo >= 10) score += 0.12;
  }
  return Math.max(0.05, Math.min(1.0, score));
}

function drawBonus(hole: PokerCard[], community: PokerCard[]): number {
  if (community.length >= 5) return 0;
  const all = [...hole, ...community];
  let bonus = 0;

  // Flush draw (4 of a suit)
  const suitCounts = new Map<Suit, number>();
  for (const c of all) suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1);
  if (Array.from(suitCounts.values()).some((n) => n === 4)) {
    bonus += 0.16;
  }

  // Straight draw (4 consecutive ranks in a 5-rank window)
  const uniq = Array.from(new Set(all.map((c) => c.rank))).sort((a, b) => a - b);
  if (uniq.includes(14)) uniq.unshift(1);
  for (let i = 0; i <= uniq.length - 4; i++) {
    if (uniq[i + 3] - uniq[i] <= 4) {
      bonus += 0.11;
      break;
    }
  }
  return bonus;
}

export function chooseHoldemBotAction(
  state: HoldemState,
  seatIdx: number,
): { action: PlayerActionType; amount?: number } {
  const legal = getLegalActions(state, seatIdx);
  if (!legal) return { action: "check" };

  const seat = state.seats[seatIdx];
  const style = seat.style ?? "balanced";
  const pot = Math.max(1, legal.potSize);
  const potOdds = legal.canCall ? legal.callAmount / (pot + legal.callAmount) : 0;

  const tightness =
    style === "tight" ? 0.1 : style === "aggressive" ? -0.06 : style === "calling" ? -0.1 : 0;
  const aggression =
    style === "aggressive" ? 0.34 : style === "tight" ? 0.14 : style === "calling" ? 0.08 : 0.22;

  let strength = 0;
  if (state.street === "preflop") {
    strength = preflopStrength(seat.hole);
  } else {
    const rank = evaluateBestHand([...seat.hole, ...state.community]);
    const base =
      rank.category === 0
        ? 0.16 + (rank.tiebreak[0] - 2) * 0.015
        : rank.category === 1
          ? 0.42 + (rank.tiebreak[0] - 2) * 0.018
          : rank.category === 2
            ? 0.68
            : rank.category === 3
              ? 0.8
              : 0.9 + rank.category * 0.018;
    strength = Math.min(1, base + drawBonus(seat.hole, state.community));
  }

  // Slight noise so bots aren't robotic
  const jitter = (Math.random() - 0.5) * 0.12;
  const eff = strength + jitter;

  const pickSizing = (fraction: number): number => {
    const raw = legal.isRaise
      ? state.currentBet + Math.max(state.lastRaiseSize, Math.round(pot * fraction))
      : Math.max(state.bigBlind, Math.round(pot * fraction));
    return Math.max(legal.minTotalBet, Math.min(legal.maxTotalBet, raw));
  };

  // Monster hand: raise or go big
  if (eff >= 0.82 && legal.canBetOrRaise) {
    if (Math.random() < 0.18 && state.street === "river") {
      return { action: "allin" };
    }
    return {
      action: legal.isRaise ? "raise" : "bet",
      amount: pickSizing(0.7 + Math.random() * 0.35),
    };
  }

  // Strong hand: raise sometimes, call otherwise
  if (eff >= 0.62 + tightness) {
    if (legal.canBetOrRaise && Math.random() < aggression + 0.25) {
      return {
        action: legal.isRaise ? "raise" : "bet",
        amount: pickSizing(0.48 + Math.random() * 0.25),
      };
    }
    if (legal.canCall) return { action: "call" };
    return { action: "check" };
  }

  // Marginal hand or bluff opportunity
  if (legal.canCheck) {
    if (legal.canBetOrRaise && Math.random() < aggression * 0.55) {
      return { action: "bet", amount: pickSizing(0.4) };
    }
    return { action: "check" };
  }

  // Facing a bet
  const callThreshold = Math.max(0.28 + tightness, potOdds + 0.12 + tightness * 0.5);
  if (eff >= callThreshold) {
    if (legal.canBetOrRaise && Math.random() < aggression * 0.25 && eff > 0.52) {
      return { action: "raise", amount: pickSizing(0.55) };
    }
    return { action: "call" };
  }

  // Occasional bluff call on small preflop limps/min-raises
  if (style === "calling" && legal.callAmount <= state.bigBlind * 2 && Math.random() < 0.45) {
    return { action: "call" };
  }

  return { action: "fold" };
}
