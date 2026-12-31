export type Suit = "S" | "H" | "D" | "C";
export type Color = "black" | "red";
export type DrawMode = 1 | 3;

export interface Card {
  id: string;
  suit: Suit;
  rank: number; // 1 (Ace) .. 13 (King)
  faceUp: boolean;
}

export type PileLocation =
  | { zone: "stock" }
  | { zone: "waste" }
  | { zone: "foundation"; index: number }
  | { zone: "tableau"; index: number; cardIndex?: number };

export interface HintMove {
  from: PileLocation;
  to: PileLocation;
  cardIds: string[];
  label: string;
}

interface GameSnapshot {
  stock: Card[];
  waste: Card[];
  foundations: Card[][];
  tableau: Card[][];
  score: number;
  moves: number;
  recycles: number;
  won: boolean;
}

export interface GameState {
  seed: number;
  drawMode: DrawMode;
  stock: Card[];
  waste: Card[];
  foundations: Card[][]; // 4 piles
  tableau: Card[][]; // 7 piles
  score: number;
  moves: number;
  recycles: number;
  started: boolean;
  won: boolean;
  history: GameSnapshot[];
}

export const SUITS: Suit[] = ["S", "H", "D", "C"];
export const SUIT_NAMES: Record<Suit, string> = {
  S: "Spades",
  H: "Hearts",
  D: "Diamonds",
  C: "Clubs",
};
export const SUIT_SYMBOLS: Record<Suit, string> = {
  S: "♠",
  H: "♥",
  D: "♦",
  C: "♣",
};

const RANK_LABELS: Record<number, string> = {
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

export function rankLabel(rank: number): string {
  return RANK_LABELS[rank] ?? String(rank);
}

export function cardImageFile(card: Card): string {
  return `${rankLabel(card.rank)}${card.suit}.png`;
}

export function cardDisplayName(card: Card): string {
  return `${rankLabel(card.rank)}${SUIT_SYMBOLS[card.suit]}`;
}

export function suitColor(suit: Suit): Color {
  return suit === "H" || suit === "D" ? "red" : "black";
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

export function randomSeed(): number {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] >>> 0;
  }
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

export function createDeck(seed: number): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({
        id: `${rankLabel(rank)}${suit}`,
        suit,
        rank,
        faceUp: false,
      });
    }
  }
  const rng = mulberry32(seed);
  // Fisher-Yates shuffle
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function createGame(
  seed: number = randomSeed(),
  drawMode: DrawMode = 1,
): GameState {
  const deck = createDeck(seed);
  const tableau: Card[][] = Array.from({ length: 7 }, () => []);
  let cursor = 0;

  for (let col = 0; col < 7; col++) {
    for (let row = 0; row <= col; row++) {
      const card = deck[cursor++];
      card.faceUp = row === col;
      tableau[col].push(card);
    }
  }

  const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));

  return {
    seed,
    drawMode,
    stock,
    waste: [],
    foundations: [[], [], [], []],
    tableau,
    score: 0,
    moves: 0,
    recycles: 0,
    started: false,
    won: false,
    history: [],
  };
}

export function restartGame(state: GameState): GameState {
  return createGame(state.seed, state.drawMode);
}

function cloneCards(cards: Card[]): Card[] {
  return cards.map((c) => ({ ...c }));
}

function takeSnapshot(state: GameState): GameSnapshot {
  return {
    stock: cloneCards(state.stock),
    waste: cloneCards(state.waste),
    foundations: state.foundations.map(cloneCards),
    tableau: state.tableau.map(cloneCards),
    score: state.score,
    moves: state.moves,
    recycles: state.recycles,
    won: state.won,
  };
}

function pushHistory(state: GameState): void {
  state.history.push(takeSnapshot(state));
}

function clampScore(score: number): number {
  return Math.max(0, score);
}

export function undoMove(state: GameState): boolean {
  const snap = state.history.pop();
  if (!snap) return false;
  state.stock = snap.stock;
  state.waste = snap.waste;
  state.foundations = snap.foundations;
  state.tableau = snap.tableau;
  state.score = snap.score;
  state.moves = snap.moves;
  state.recycles = snap.recycles;
  state.won = snap.won;
  return true;
}

export function canPlaceOnFoundation(card: Card, foundation: Card[]): boolean {
  if (foundation.length === 0) {
    return card.rank === 1;
  }
  const top = foundation[foundation.length - 1];
  return top.suit === card.suit && card.rank === top.rank + 1;
}

export function canPlaceOnTableau(card: Card, pile: Card[]): boolean {
  if (pile.length === 0) {
    return card.rank === 13;
  }
  const top = pile[pile.length - 1];
  if (!top.faceUp) return false;
  return suitColor(top.suit) !== suitColor(card.suit) && card.rank === top.rank - 1;
}

export function isValidTableauRun(cards: Card[]): boolean {
  if (cards.length === 0) return false;
  for (let i = 0; i < cards.length; i++) {
    if (!cards[i].faceUp) return false;
    if (i > 0) {
      const prev = cards[i - 1];
      const curr = cards[i];
      if (
        suitColor(prev.suit) === suitColor(curr.suit) ||
        curr.rank !== prev.rank - 1
      ) {
        return false;
      }
    }
  }
  return true;
}

export function getMovableCards(
  state: GameState,
  from: PileLocation,
): Card[] | null {
  if (from.zone === "waste") {
    if (state.waste.length === 0) return null;
    return [state.waste[state.waste.length - 1]];
  }
  if (from.zone === "foundation") {
    const pile = state.foundations[from.index];
    if (!pile || pile.length === 0) return null;
    return [pile[pile.length - 1]];
  }
  if (from.zone === "tableau") {
    const pile = state.tableau[from.index];
    if (!pile || pile.length === 0) return null;
    const startIdx = from.cardIndex ?? pile.length - 1;
    if (startIdx < 0 || startIdx >= pile.length) return null;
    const run = pile.slice(startIdx);
    return isValidTableauRun(run) ? run : null;
  }
  return null;
}

export function canMove(
  state: GameState,
  from: PileLocation,
  to: PileLocation,
): boolean {
  if (state.won) return false;
  const moving = getMovableCards(state, from);
  if (!moving || moving.length === 0) return false;

  if (to.zone === "foundation") {
    if (moving.length !== 1) return false;
    if (from.zone === "foundation") return false;
    const foundation = state.foundations[to.index];
    if (!foundation) return false;
    return canPlaceOnFoundation(moving[0], foundation);
  }

  if (to.zone === "tableau") {
    if (from.zone === "tableau" && from.index === to.index) return false;
    const target = state.tableau[to.index];
    if (!target) return false;
    return canPlaceOnTableau(moving[0], target);
  }

  return false;
}

export function checkWin(state: GameState): boolean {
  return state.foundations.every((f) => f.length === 13);
}

export function drawFromStock(state: GameState): "draw" | "recycle" | "none" {
  if (state.won) return "none";
  if (state.stock.length === 0 && state.waste.length === 0) return "none";

  pushHistory(state);
  state.started = true;

  if (state.stock.length > 0) {
    const count = Math.min(state.drawMode, state.stock.length);
    for (let i = 0; i < count; i++) {
      const card = state.stock.pop()!;
      card.faceUp = true;
      state.waste.push(card);
    }
    state.moves++;
    return "draw";
  }

  // Recycle waste back to stock preserving draw order
  while (state.waste.length > 0) {
    const card = state.waste.pop()!;
    card.faceUp = false;
    state.stock.push(card);
  }
  state.recycles++;
  state.moves++;
  if (state.drawMode === 1) {
    state.score = clampScore(state.score - 100);
  } else if (state.recycles >= 3) {
    state.score = clampScore(state.score - 20);
  }
  return "recycle";
}

export function executeMove(
  state: GameState,
  from: PileLocation,
  to: PileLocation,
): { moved: boolean; flipped: boolean; won: boolean } {
  if (!canMove(state, from, to)) {
    return { moved: false, flipped: false, won: state.won };
  }

  pushHistory(state);
  state.started = true;

  let movedCards: Card[] = [];
  let flipped = false;

  if (from.zone === "waste") {
    movedCards = [state.waste.pop()!];
  } else if (from.zone === "foundation") {
    movedCards = [state.foundations[from.index].pop()!];
  } else if (from.zone === "tableau") {
    const pile = state.tableau[from.index];
    const startIdx = from.cardIndex ?? pile.length - 1;
    movedCards = pile.splice(startIdx);
    if (pile.length > 0 && !pile[pile.length - 1].faceUp) {
      pile[pile.length - 1].faceUp = true;
      flipped = true;
      state.score += 5;
    }
  }

  if (to.zone === "foundation") {
    state.foundations[to.index].push(movedCards[0]);
    state.score += 10;
  } else if (to.zone === "tableau") {
    state.tableau[to.index].push(...movedCards);
    if (from.zone === "waste") {
      state.score += 5;
    } else if (from.zone === "foundation") {
      state.score = clampScore(state.score - 15);
    }
  }

  state.moves++;
  if (checkWin(state)) {
    state.won = true;
  }

  return { moved: true, flipped, won: state.won };
}

export function findFoundationDestination(
  state: GameState,
  from: PileLocation,
): PileLocation | null {
  const moving = getMovableCards(state, from);
  if (!moving || moving.length !== 1) return null;
  const card = moving[0];

  // Prefer non-empty foundation matching suit
  for (let i = 0; i < 4; i++) {
    if (state.foundations[i].length > 0 && canPlaceOnFoundation(card, state.foundations[i])) {
      return { zone: "foundation", index: i };
    }
  }
  // Otherwise first empty foundation (for Ace)
  for (let i = 0; i < 4; i++) {
    if (state.foundations[i].length === 0 && canPlaceOnFoundation(card, state.foundations[i])) {
      return { zone: "foundation", index: i };
    }
  }
  return null;
}

export function findBestDestination(
  state: GameState,
  from: PileLocation,
): PileLocation | null {
  if (state.won) return null;
  const moving = getMovableCards(state, from);
  if (!moving || moving.length === 0) return null;

  // 1. Single card to foundation
  if (moving.length === 1 && from.zone !== "foundation") {
    const fDest = findFoundationDestination(state, from);
    if (fDest) return fDest;
  }

  // 2. Non-empty tableau pile first (avoid pointless King hopping)
  for (let t = 0; t < 7; t++) {
    if (state.tableau[t].length === 0) continue;
    const dest: PileLocation = { zone: "tableau", index: t };
    if (canMove(state, from, dest)) return dest;
  }

  // 3. Empty tableau pile (only for Kings, skip moving a King that's already alone at base)
  const isBaseKing =
    from.zone === "tableau" &&
    (from.cardIndex ?? state.tableau[from.index].length - 1) === 0;
  if (!isBaseKing) {
    for (let t = 0; t < 7; t++) {
      if (state.tableau[t].length !== 0) continue;
      const dest: PileLocation = { zone: "tableau", index: t };
      if (canMove(state, from, dest)) return dest;
    }
  }

  return null;
}

export function canAutoComplete(state: GameState): boolean {
  if (state.won) return false;
  if (state.stock.length > 0 || state.waste.length > 0) return false;
  const anyTableauCard = state.tableau.some((p) => p.length > 0);
  if (!anyTableauCard) return false;
  return state.tableau.every((pile) => pile.every((card) => card.faceUp));
}

export function findAutoCompleteMove(
  state: GameState,
): { from: PileLocation; to: PileLocation } | null {
  if (!canAutoComplete(state)) return null;

  // Pick lowest rank top card from tableau that can go to foundation
  let bestRank = Infinity;
  let best: { from: PileLocation; to: PileLocation } | null = null;

  for (let col = 0; col < 7; col++) {
    const pile = state.tableau[col];
    if (pile.length === 0) continue;
    const card = pile[pile.length - 1];
    const from: PileLocation = {
      zone: "tableau",
      index: col,
      cardIndex: pile.length - 1,
    };
    const to = findFoundationDestination(state, from);
    if (to && card.rank < bestRank) {
      bestRank = card.rank;
      best = { from, to };
    }
  }
  return best;
}

export function findHint(state: GameState): HintMove | null {
  if (state.won) return null;

  // 1. Any tableau card -> foundation
  for (let col = 0; col < 7; col++) {
    const pile = state.tableau[col];
    if (pile.length === 0) continue;
    const idx = pile.length - 1;
    const from: PileLocation = { zone: "tableau", index: col, cardIndex: idx };
    const to = findFoundationDestination(state, from);
    if (to) {
      const card = pile[idx];
      return {
        from,
        to,
        cardIds: [card.id],
        label: `Move ${cardDisplayName(card)} to the foundation.`,
      };
    }
  }

  // 2. Waste top card -> foundation
  if (state.waste.length > 0) {
    const from: PileLocation = { zone: "waste" };
    const to = findFoundationDestination(state, from);
    if (to) {
      const card = state.waste[state.waste.length - 1];
      return {
        from,
        to,
        cardIds: [card.id],
        label: `Move ${cardDisplayName(card)} from waste to the foundation.`,
      };
    }
  }

  // 3. Tableau run -> tableau where it reveals a face-down card or frees an empty column
  for (let col = 0; col < 7; col++) {
    const pile = state.tableau[col];
    const firstFaceUp = pile.findIndex((c) => c.faceUp);
    if (firstFaceUp === -1) continue;
    const exposesFaceDown = firstFaceUp > 0;
    const run = pile.slice(firstFaceUp);
    if (!isValidTableauRun(run)) continue;
    const lead = run[0];

    for (let dst = 0; dst < 7; dst++) {
      if (dst === col) continue;
      const target = state.tableau[dst];
      // Skip moving a base King onto an empty column
      if (lead.rank === 13 && firstFaceUp === 0 && target.length === 0) continue;
      // Prefer meaningful moves: reveals a face-down card, or frees a non-King column
      if (!exposesFaceDown && !(firstFaceUp === 0 && lead.rank !== 13)) continue;
      const from: PileLocation = { zone: "tableau", index: col, cardIndex: firstFaceUp };
      const to: PileLocation = { zone: "tableau", index: dst };
      if (canMove(state, from, to)) {
        return {
          from,
          to,
          cardIds: run.map((c) => c.id),
          label:
            target.length === 0
              ? `Move ${cardDisplayName(lead)} to an empty column.`
              : `Move ${cardDisplayName(lead)} onto ${cardDisplayName(target[target.length - 1])}.`,
        };
      }
    }
  }

  // 4. Waste -> tableau
  if (state.waste.length > 0) {
    const card = state.waste[state.waste.length - 1];
    const from: PileLocation = { zone: "waste" };
    for (let dst = 0; dst < 7; dst++) {
      const to: PileLocation = { zone: "tableau", index: dst };
      if (canMove(state, from, to)) {
        const target = state.tableau[dst];
        return {
          from,
          to,
          cardIds: [card.id],
          label:
            target.length === 0
              ? `Move ${cardDisplayName(card)} from waste to an empty column.`
              : `Move ${cardDisplayName(card)} from waste onto ${cardDisplayName(target[target.length - 1])}.`,
        };
      }
    }
  }

  // 5. Partial tableau move that unlocks a foundation move
  for (let col = 0; col < 7; col++) {
    const pile = state.tableau[col];
    for (let idx = 1; idx < pile.length; idx++) {
      if (!pile[idx - 1].faceUp || !pile[idx].faceUp) continue;
      const below = pile[idx - 1];
      const canBelowGoFoundation = state.foundations.some((f) =>
        canPlaceOnFoundation(below, f),
      );
      if (!canBelowGoFoundation) continue;
      const run = pile.slice(idx);
      if (!isValidTableauRun(run)) continue;
      for (let dst = 0; dst < 7; dst++) {
        if (dst === col) continue;
        const from: PileLocation = { zone: "tableau", index: col, cardIndex: idx };
        const to: PileLocation = { zone: "tableau", index: dst };
        if (canMove(state, from, to)) {
          const target = state.tableau[dst];
          return {
            from,
            to,
            cardIds: run.map((c) => c.id),
            label: `Move ${cardDisplayName(run[0])} onto ${target.length ? cardDisplayName(target[target.length - 1]) : "an empty column"} to free ${cardDisplayName(below)}.`,
          };
        }
      }
    }
  }

  // 6. Draw from stock or recycle
  if (state.stock.length > 0) {
    return {
      from: { zone: "stock" },
      to: { zone: "waste" },
      cardIds: [],
      label: `Draw ${state.drawMode === 3 ? "3 cards" : "a card"} from the stock pile.`,
    };
  }
  if (state.waste.length > 0) {
    return {
      from: { zone: "waste" },
      to: { zone: "stock" },
      cardIds: [],
      label: "Recycle the waste pile back into the stock.",
    };
  }

  return null;
}

export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
