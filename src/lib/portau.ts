export type Suit = "S" | "H" | "D" | "C";
export type PortauPlayer = "player" | "bot";
export type SlotOwner = PortauPlayer | "setup";
export type BotDifficulty = "casual" | "tactical" | "master";

export interface PortauCard {
  id: string;
  suit: Suit | "JOKER";
  rank: number; // 1..13 for normal cards, 0 for Joker
  isJoker: boolean;
  jokerVariant?: "red" | "black";
}

export interface PlacementScore {
  points: 2 | 4 | 7;
  leftIdx: number; // -1 if none
  rightIdx: number; // -1 if none
  dLeft: number | null;
  dRight: number | null;
  kind: "edge" | "unequal" | "equidistant";
}

export interface PortauActionPlay {
  type: "play";
  cardId: string;
  slotIndex: number;
}

export interface PortauActionSteal {
  type: "steal";
  cardId: string;
  slotIndex: number;
}

export interface PortauActionTrade {
  type: "trade";
  cardId: string;
}

export interface PortauActionDiscardAll {
  type: "discardAll";
}

export type PortauAction =
  | PortauActionPlay
  | PortauActionSteal
  | PortauActionTrade
  | PortauActionDiscardAll;

export interface PortauLogEntry {
  id: number;
  actor: PortauPlayer | "system";
  message: string;
  pointsDelta?: number;
}

export interface PortauState {
  seed: number;
  slots: Array<PortauCard | null>; // length 13 (index 0 = A .. index 12 = K)
  slotOwners: Array<SlotOwner | null>;
  deck: PortauCard[];
  discard: PortauCard[];
  hands: Record<PortauPlayer, PortauCard[]>;
  scores: Record<PortauPlayer, number>;
  turn: PortauPlayer;
  tradesThisTurn: number;
  drawnThisTurnIds: string[]; // cards drawn via Trade 1 this turn cannot be traded again this turn
  turnsTaken: number;
  finished: boolean;
  winner: PortauPlayer | "draw" | null;
  log: PortauLogEntry[];
  nextLogId: number;
}

export const SLOT_COUNT = 13;
export const HAND_SIZE = 4;
export const MAX_TRADES_PER_TURN = 4;
export const SUITS: Suit[] = ["S", "H", "D", "C"];
export const SUIT_SYMBOLS: Record<Suit, string> = {
  S: "♠",
  H: "♥",
  D: "♦",
  C: "♣",
};
export const RANK_LABELS: Record<number, string> = {
  1: "A",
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
};

export function slotLabel(slotIndex: number): string {
  return RANK_LABELS[slotIndex + 1] ?? String(slotIndex + 1);
}

export function portauCardImage(card: PortauCard): string {
  if (card.isJoker) {
    return card.jokerVariant === "black" ? "JOKER_B.png" : "JOKER_R.png";
  }
  return `${RANK_LABELS[card.rank]}${card.suit}.png`;
}

export function portauCardName(card: PortauCard): string {
  if (card.isJoker) {
    return card.jokerVariant === "black" ? "Black Joker" : "Red Joker";
  }
  return `${RANK_LABELS[card.rank]}${SUIT_SYMBOLS[card.suit as Suit]}`;
}

export function otherPlayer(p: PortauPlayer): PortauPlayer {
  return p === "player" ? "bot" : "player";
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomPortauSeed(): number {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] >>> 0;
  }
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

function shuffleInPlace<T>(arr: T[], rng: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

export function createPortauDeck(seed: number): PortauCard[] {
  const deck: PortauCard[] = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({
        id: `${RANK_LABELS[rank]}${suit}`,
        suit,
        rank,
        isJoker: false,
      });
    }
  }
  // 4 Jokers (2 Red, 2 Black) -> 56-card Portau deck
  deck.push(
    { id: "JOKER_R1", suit: "JOKER", rank: 0, isJoker: true, jokerVariant: "red" },
    { id: "JOKER_R2", suit: "JOKER", rank: 0, isJoker: true, jokerVariant: "red" },
    { id: "JOKER_B1", suit: "JOKER", rank: 0, isJoker: true, jokerVariant: "black" },
    { id: "JOKER_B2", suit: "JOKER", rank: 0, isJoker: true, jokerVariant: "black" },
  );
  shuffleInPlace(deck, mulberry32(seed));
  return deck;
}

function pushLog(
  state: PortauState,
  actor: PortauPlayer | "system",
  message: string,
  pointsDelta?: number,
): void {
  state.log.unshift({
    id: state.nextLogId++,
    actor,
    message,
    pointsDelta,
  });
  if (state.log.length > 24) {
    state.log.length = 24;
  }
}

export function createPortauGame(
  seed: number = randomPortauSeed(),
  firstTurn: PortauPlayer = "player",
): PortauState {
  const deck = createPortauDeck(seed);
  const slots: Array<PortauCard | null> = Array(SLOT_COUNT).fill(null);
  const slotOwners: Array<SlotOwner | null> = Array(SLOT_COUNT).fill(null);

  // Pull a random non-Joker starting card onto the board
  const startIdx = deck.findIndex((c) => !c.isJoker);
  const startCard = deck.splice(startIdx, 1)[0];
  slots[startCard.rank - 1] = startCard;
  slotOwners[startCard.rank - 1] = "setup";

  const playerHand = deck.splice(0, HAND_SIZE);
  const botHand = deck.splice(0, HAND_SIZE);

  const state: PortauState = {
    seed,
    slots,
    slotOwners,
    deck,
    discard: [],
    hands: {
      player: playerHand,
      bot: botHand,
    },
    scores: {
      player: 0,
      bot: 0,
    },
    turn: firstTurn,
    tradesThisTurn: 0,
    drawnThisTurnIds: [],
    turnsTaken: 0,
    finished: false,
    winner: null,
    log: [],
    nextLogId: 1,
  };

  pushLog(
    state,
    "system",
    `Match started with ${portauCardName(startCard)} on slot ${slotLabel(startCard.rank - 1)}.`,
  );
  return state;
}

export function scorePlacement(
  slots: Array<PortauCard | null>,
  slotIndex: number,
): PlacementScore {
  let leftIdx = -1;
  for (let i = slotIndex - 1; i >= 0; i--) {
    if (slots[i] !== null) {
      leftIdx = i;
      break;
    }
  }
  let rightIdx = -1;
  for (let i = slotIndex + 1; i < SLOT_COUNT; i++) {
    if (slots[i] !== null) {
      rightIdx = i;
      break;
    }
  }

  if (leftIdx === -1 || rightIdx === -1) {
    return {
      points: 2,
      leftIdx,
      rightIdx,
      dLeft: leftIdx === -1 ? null : slotIndex - leftIdx,
      dRight: rightIdx === -1 ? null : rightIdx - slotIndex,
      kind: "edge",
    };
  }

  const dLeft = slotIndex - leftIdx;
  const dRight = rightIdx - slotIndex;
  if (dLeft === dRight) {
    return {
      points: 7,
      leftIdx,
      rightIdx,
      dLeft,
      dRight,
      kind: "equidistant",
    };
  }
  return {
    points: 4,
    leftIdx,
    rightIdx,
    dLeft,
    dRight,
    kind: "unequal",
  };
}

export function getValidSlotsForCard(
  slots: Array<PortauCard | null>,
  card: PortauCard,
): Array<{ slotIndex: number; action: "play" | "steal"; score: number }> {
  const out: Array<{ slotIndex: number; action: "play" | "steal"; score: number }> = [];
  if (card.isJoker) {
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (slots[i] === null) {
        out.push({
          slotIndex: i,
          action: "play",
          score: scorePlacement(slots, i).points,
        });
      }
    }
    return out;
  }

  const targetIdx = card.rank - 1;
  const occupant = slots[targetIdx];
  if (occupant === null) {
    out.push({
      slotIndex: targetIdx,
      action: "play",
      score: scorePlacement(slots, targetIdx).points,
    });
  } else if (occupant.isJoker) {
    out.push({
      slotIndex: targetIdx,
      action: "steal",
      score: 0,
    });
  }
  return out;
}

export function canTradeCard(
  state: PortauState,
  player: PortauPlayer,
  cardId: string,
): boolean {
  if (state.finished || state.turn !== player) return false;
  if (state.scores[player] < 1) return false;
  if (state.tradesThisTurn >= MAX_TRADES_PER_TURN) return false;
  if (state.drawnThisTurnIds.includes(cardId)) return false;
  if (state.deck.length === 0 && state.discard.length === 0) return false;
  return state.hands[player].some((c) => c.id === cardId);
}

export function isCardPlayable(slots: Array<PortauCard | null>, card: PortauCard): boolean {
  return getValidSlotsForCard(slots, card).length > 0;
}

export function isCardDead(slots: Array<PortauCard | null>, card: PortauCard): boolean {
  if (card.isJoker) return false;
  const occupant = slots[card.rank - 1];
  return occupant !== null && !occupant.isJoker;
}

function drawOne(state: PortauState): PortauCard | null {
  if (state.deck.length === 0) {
    if (state.discard.length === 0) return null;
    state.deck = state.discard.splice(0);
    shuffleInPlace(state.deck, mulberry32(randomPortauSeed()));
  }
  return state.deck.shift() ?? null;
}

function checkGameEnd(state: PortauState): void {
  const allFilled = state.slots.every((s) => s !== null);
  if (!allFilled) return;

  state.finished = true;
  if (state.scores.player > state.scores.bot) {
    state.winner = "player";
    pushLog(state, "system", `Board complete! You win ${state.scores.player}–${state.scores.bot}.`);
  } else if (state.scores.bot > state.scores.player) {
    state.winner = "bot";
    pushLog(state, "system", `Board complete! Bot wins ${state.scores.bot}–${state.scores.player}.`);
  } else {
    state.winner = "draw";
    pushLog(state, "system", `Board complete! It's a draw at ${state.scores.player}–${state.scores.bot}.`);
  }
}

function advanceTurn(state: PortauState): void {
  state.tradesThisTurn = 0;
  state.drawnThisTurnIds = [];
  state.turnsTaken++;
  state.turn = otherPlayer(state.turn);
}

export function applyPortauAction(
  state: PortauState,
  player: PortauPlayer,
  action: PortauAction,
): {
  ok: boolean;
  pointsDelta: number;
  placedCard?: PortauCard;
  stolenJoker?: PortauCard;
  slotIndex?: number;
  drawnCard?: PortauCard | null;
  placement?: PlacementScore;
} {
  if (state.finished || state.turn !== player) {
    return { ok: false, pointsDelta: 0 };
  }

  const hand = state.hands[player];
  const actorName = player === "player" ? "You" : "Bot";

  if (action.type === "play") {
    const idx = hand.findIndex((c) => c.id === action.cardId);
    if (idx === -1) return { ok: false, pointsDelta: 0 };
    const card = hand[idx];
    if (action.slotIndex < 0 || action.slotIndex >= SLOT_COUNT) {
      return { ok: false, pointsDelta: 0 };
    }
    if (state.slots[action.slotIndex] !== null) {
      return { ok: false, pointsDelta: 0 };
    }
    if (!card.isJoker && card.rank - 1 !== action.slotIndex) {
      return { ok: false, pointsDelta: 0 };
    }

    const placement = scorePlacement(state.slots, action.slotIndex);
    hand.splice(idx, 1);
    state.slots[action.slotIndex] = card;
    state.slotOwners[action.slotIndex] = player;
    state.scores[player] += placement.points;

    const kindText =
      placement.kind === "equidistant"
        ? "equidistant!"
        : placement.kind === "unequal"
          ? "between cards"
          : "edge";
    pushLog(
      state,
      player,
      `${actorName} placed ${portauCardName(card)} on ${slotLabel(action.slotIndex)} (${kindText}).`,
      placement.points,
    );

    const drawn = drawOne(state);
    if (drawn) hand.push(drawn);

    checkGameEnd(state);
    if (!state.finished) advanceTurn(state);

    return {
      ok: true,
      pointsDelta: placement.points,
      placedCard: card,
      slotIndex: action.slotIndex,
      drawnCard: drawn,
      placement,
    };
  }

  if (action.type === "steal") {
    const idx = hand.findIndex((c) => c.id === action.cardId);
    if (idx === -1) return { ok: false, pointsDelta: 0 };
    const card = hand[idx];
    if (card.isJoker || card.rank - 1 !== action.slotIndex) {
      return { ok: false, pointsDelta: 0 };
    }
    const boardCard = state.slots[action.slotIndex];
    if (!boardCard || !boardCard.isJoker) {
      return { ok: false, pointsDelta: 0 };
    }

    // Swap natural card onto the board and steal the Joker into hand (0 points per official rules)
    hand.splice(idx, 1);
    state.slots[action.slotIndex] = card;
    state.slotOwners[action.slotIndex] = player;
    hand.push(boardCard);

    pushLog(
      state,
      player,
      `${actorName} played ${portauCardName(card)} to steal a Joker on ${slotLabel(action.slotIndex)}.`,
      0,
    );

    advanceTurn(state);
    return {
      ok: true,
      pointsDelta: 0,
      placedCard: card,
      stolenJoker: boardCard,
      slotIndex: action.slotIndex,
    };
  }

  if (action.type === "trade") {
    if (!canTradeCard(state, player, action.cardId)) {
      return { ok: false, pointsDelta: 0 };
    }
    const idx = hand.findIndex((c) => c.id === action.cardId);
    const discarded = hand.splice(idx, 1)[0];
    state.discard.push(discarded);
    state.scores[player] -= 1;
    state.tradesThisTurn++;

    const drawn = drawOne(state);
    if (drawn) {
      hand.push(drawn);
      state.drawnThisTurnIds.push(drawn.id);
    }

    pushLog(
      state,
      player,
      `${actorName} traded ${portauCardName(discarded)} for a new card.`,
      -1,
    );

    return {
      ok: true,
      pointsDelta: -1,
      drawnCard: drawn,
    };
  }

  if (action.type === "discardAll") {
    const oldCards = hand.splice(0);
    state.discard.push(...oldCards);
    for (let i = 0; i < HAND_SIZE; i++) {
      const drawn = drawOne(state);
      if (drawn) hand.push(drawn);
    }
    pushLog(
      state,
      player,
      `${actorName} discarded their hand and drew ${hand.length} new cards.`,
      0,
    );
    advanceTurn(state);
    return { ok: true, pointsDelta: 0 };
  }

  return { ok: false, pointsDelta: 0 };
}

export function listPlayableActions(
  state: PortauState,
  player: PortauPlayer,
): Array<PortauActionPlay | PortauActionSteal> {
  const actions: Array<PortauActionPlay | PortauActionSteal> = [];
  const seenJoker = new Set<string>();
  const seenRank = new Set<number>();

  for (const card of state.hands[player]) {
    if (card.isJoker) {
      // Avoid evaluating duplicate Joker variants identically
      const variantKey = card.jokerVariant ?? "red";
      if (seenJoker.has(variantKey)) continue;
      seenJoker.add(variantKey);
      for (let i = 0; i < SLOT_COUNT; i++) {
        if (state.slots[i] === null) {
          actions.push({ type: "play", cardId: card.id, slotIndex: i });
        }
      }
    } else {
      if (seenRank.has(card.rank)) continue;
      seenRank.add(card.rank);
      const valid = getValidSlotsForCard(state.slots, card);
      for (const v of valid) {
        actions.push({
          type: v.action,
          cardId: card.id,
          slotIndex: v.slotIndex,
        });
      }
    }
  }
  return actions;
}

function countRemainingCopiesOfRank(state: PortauState, rank: number): number {
  let seen = 0;
  for (const s of state.slots) {
    if (s && !s.isJoker && s.rank === rank) seen++;
  }
  for (const c of state.discard) {
    if (!c.isJoker && c.rank === rank) seen++;
  }
  for (const c of state.hands.player) {
    if (!c.isJoker && c.rank === rank) seen++;
  }
  for (const c of state.hands.bot) {
    if (!c.isJoker && c.rank === rank) seen++;
  }
  return Math.max(0, 4 - seen);
}

function evaluateBoardAfterMove(
  state: PortauState,
  botAction: PortauActionPlay | PortauActionSteal,
  difficulty: BotDifficulty,
): number {
  const botHand = state.hands.bot;
  const oppHand = state.hands.player;
  const slots = state.slots.slice();
  const card = botHand.find((c) => c.id === botAction.cardId)!;

  let immediate = 0;
  let openCount = slots.filter((s) => s === null).length;

  if (botAction.type === "play") {
    immediate = scorePlacement(slots, botAction.slotIndex).points;
    slots[botAction.slotIndex] = card;
    openCount--;
  } else {
    // Steal Joker
    immediate = 0;
    slots[botAction.slotIndex] = card;
  }

  // If this play finishes the game, prioritize winning!
  if (openCount === 0) {
    const projectedDiff = state.scores.bot + immediate - state.scores.player;
    return projectedDiff > 0 ? 1000 + projectedDiff : projectedDiff === 0 ? 500 : projectedDiff - 100;
  }

  // Approximate opponent hand after our move (plus stolen Joker if we stole)
  const simOppHand = oppHand.slice();
  const simBotHand = botHand.filter((c) => c.id !== botAction.cardId);
  if (botAction.type === "steal") {
    simBotHand.push({
      id: "SIM_STOLEN",
      suit: "JOKER",
      rank: 0,
      isJoker: true,
      jokerVariant: "red",
    });
  }

  // Basic tactical score starts with immediate gain
  let score = immediate;

  // Value holding a Joker in hand (decreases as board fills up)
  const jokerHandValue = Math.min(4.2, openCount * 0.85);
  if (card.isJoker) {
    // Spending a Joker costs flexibility; only great if +7 or locking a win
    score -= jokerHandValue * (difficulty === "master" ? 1.0 : 0.72);
  }
  if (botAction.type === "steal") {
    // Stealing a Joker nets us a huge asset AND removes a vulnerable Joker from board
    score += jokerHandValue + 1.1;
  }

  // Check opponent's best visible immediate reply (hands-up game!)
  let bestOppReply = 0;
  let oppCanStealOurNewJoker = false;

  for (const oc of simOppHand) {
    if (oc.isJoker) {
      for (let i = 0; i < SLOT_COUNT; i++) {
        if (slots[i] === null) {
          const pts = scorePlacement(slots, i).points;
          if (pts > bestOppReply) bestOppReply = pts;
        }
      }
    } else {
      const idx = oc.rank - 1;
      if (slots[idx] === null) {
        const pts = scorePlacement(slots, idx).points;
        if (pts > bestOppReply) bestOppReply = pts;
      } else if (slots[idx]?.isJoker) {
        if (card.isJoker && idx === botAction.slotIndex) {
          oppCanStealOurNewJoker = true;
        }
        // Opponent stealing a Joker gives them flexibility too
        const stealSwing = Math.min(3.8, openCount * 0.7);
        if (stealSwing > bestOppReply) bestOppReply = stealSwing;
      }
    }
  }

  if (difficulty === "tactical") {
    score -= bestOppReply * 0.55;
    if (oppCanStealOurNewJoker) score -= 4.5;
    return score;
  }

  // Master evaluation: exact opponent reply + future 7-pt setup check + Joker steal risk
  score -= bestOppReply * 0.78;

  if (card.isJoker) {
    if (oppCanStealOurNewJoker) {
      // Terrible to gift a Joker directly to the opponent's matching card
      score -= 6.5;
    } else {
      // Penalize based on unseen natural copies left in the deck
      const copiesLeft = countRemainingCopiesOfRank(state, botAction.slotIndex + 1);
      score -= copiesLeft * 0.65;
    }
  }

  // Check if our own remaining hand unlocks a +7 on the next turn
  let botNextSevenBonus = 0;
  for (const bc of simBotHand) {
    if (bc.isJoker) continue;
    const idx = bc.rank - 1;
    if (slots[idx] === null && scorePlacement(slots, idx).points === 7) {
      botNextSevenBonus = 1.6;
      break;
    }
  }
  score += botNextSevenBonus;

  // Prefer placing onto a slot that helps reduce opponent's potential +7s from deck
  if (botAction.type === "play" && !card.isJoker) {
    // Check if an open neighbor slot becomes a +7 trap for the player
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (slots[i] !== null) continue;
      if (scorePlacement(slots, i).points === 7) {
        const oppHasIt = simOppHand.some((c) => !c.isJoker && c.rank - 1 === i);
        if (oppHasIt) {
          score -= 1.4;
        }
      }
    }
  }

  return score;
}

export function chooseBotAction(
  state: PortauState,
  difficulty: BotDifficulty = "tactical",
): PortauAction {
  const hand = state.hands.bot;
  const playable = listPlayableActions(state, "bot");
  const openCount = state.slots.filter((s) => s === null).length;

  // No playable card at all: trade dead card if score >= 1 & allowed, else Discard All
  if (playable.length === 0) {
    const tradeable = hand.filter((c) => canTradeCard(state, "bot", c.id));
    if (tradeable.length > 0 && state.scores.bot >= 1) {
      // Prefer trading a dead card when open slots are plentiful
      if (openCount >= 2 || state.scores.bot >= 2) {
        return { type: "trade", cardId: tradeable[0].id };
      }
    }
    return { type: "discardAll" };
  }

  // Casual bot: mostly greedy immediate play with slight randomness
  if (difficulty === "casual") {
    const ranked = playable
      .map((action) => {
        let val =
          action.type === "steal"
            ? 3.5 // likes stealing jokers
            : scorePlacement(state.slots, action.slotIndex).points;
        val += Math.random() * 1.4;
        return { action, val };
      })
      .sort((a, b) => b.val - a.val);
    return ranked[0].action;
  }

  // Tactical & Master: score all playable actions
  const scored = playable
    .map((action) => ({
      action,
      val: evaluateBoardAfterMove(state, action, difficulty),
    }))
    .sort((a, b) => b.val - a.val);

  const best = scored[0];

  // Smart trading: if our best move is weak (+2 or spending a Joker for low value),
  // we have dead cards we can trade, and plenty of game remains, trade a dead card first!
  if (
    state.scores.bot >= 1 &&
    state.tradesThisTurn < MAX_TRADES_PER_TURN &&
    openCount >= 4 &&
    best.val < (difficulty === "master" ? 1.0 : 0.4)
  ) {
    const deadTradeable = hand.find(
      (c) => isCardDead(state.slots, c) && canTradeCard(state, "bot", c.id),
    );
    if (deadTradeable) {
      return { type: "trade", cardId: deadTradeable.id };
    }
  }

  return best.action;
}
