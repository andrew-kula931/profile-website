export type MancalaPlayer = "player" | "bot";
export type MancalaDifficulty = "casual" | "tactical" | "master";

// Pit layout (counter-clockwise 0..13):
// Player side: 0, 1, 2, 3, 4, 5 | Player store: 6
// Bot side:    7, 8, 9, 10, 11, 12 | Bot store: 13
export const PLAYER_STORE = 6;
export const BOT_STORE = 13;
export const BOARD_SIZE = 14;

export interface MancalaSnapshot {
  pits: number[];
  turn: MancalaPlayer;
  moveCount: number;
  lastPit: number | null;
  lastLanding: number | null;
  lastCaptured: boolean;
  lastExtraTurn: boolean;
}

export interface MancalaLogEntry {
  id: number;
  message: string;
  tone: "player" | "bot" | "system";
  badge?: string;
}

export interface MancalaState {
  pits: number[];
  seedsPerPit: number;
  turn: MancalaPlayer;
  finished: boolean;
  winner: MancalaPlayer | "draw" | null;
  moveCount: number;
  lastPit: number | null;
  lastLanding: number | null;
  lastCaptured: boolean;
  lastExtraTurn: boolean;
  history: MancalaSnapshot[];
  log: MancalaLogEntry[];
  nextLogId: number;
}

export interface MancalaStep {
  pit: number;
  stonesAfter: number;
  isFinal: boolean;
}

export interface MancalaMoveOutcome {
  ok: boolean;
  actor: MancalaPlayer;
  sourcePit: number;
  stonesPicked: number;
  steps: MancalaStep[];
  landingPit: number;
  extraTurn: boolean;
  capturedAmount: number;
  capturedFromPit: number | null;
  sweptRemaining: boolean;
  finished: boolean;
}

export function createMancalaGame(
  seedsPerPit = 4,
  startingPlayer: MancalaPlayer = "player",
): MancalaState {
  const pits = Array.from({ length: BOARD_SIZE }, (_, idx) =>
    idx === PLAYER_STORE || idx === BOT_STORE ? 0 : seedsPerPit,
  );
  return {
    pits,
    seedsPerPit,
    turn: startingPlayer,
    finished: false,
    winner: null,
    moveCount: 0,
    lastPit: null,
    lastLanding: null,
    lastCaptured: false,
    lastExtraTurn: false,
    history: [],
    log: [
      {
        id: 1,
        message:
          startingPlayer === "player"
            ? `New match (${seedsPerPit} stones/pit) — Your turn!`
            : `New match (${seedsPerPit} stones/pit) — Bot starts.`,
        tone: "system",
      },
    ],
    nextLogId: 2,
  };
}

export function getLegalPits(
  pits: readonly number[],
  actor: MancalaPlayer,
): number[] {
  const start = actor === "player" ? 0 : 7;
  const end = actor === "player" ? 5 : 12;
  const legal: number[] = [];
  for (let i = start; i <= end; i++) {
    if (pits[i] > 0) legal.push(i);
  }
  return legal;
}

export function isOwnPit(actor: MancalaPlayer, idx: number): boolean {
  return actor === "player" ? idx >= 0 && idx <= 5 : idx >= 7 && idx <= 12;
}

export function ownStoreIndex(actor: MancalaPlayer): number {
  return actor === "player" ? PLAYER_STORE : BOT_STORE;
}

export function opponentStoreIndex(actor: MancalaPlayer): number {
  return actor === "player" ? BOT_STORE : PLAYER_STORE;
}

export function oppositePitIndex(idx: number): number {
  return 12 - idx;
}

export function pitLabel(actor: MancalaPlayer, idx: number): string {
  if (idx === PLAYER_STORE) return "Your Store";
  if (idx === BOT_STORE) return "Bot Store";
  if (actor === "player") return `Pit ${idx + 1}`;
  return `Bot Pit ${idx - 6}`;
}

export function simulatePitsMove(
  pits: readonly number[],
  actor: MancalaPlayer,
  pitIdx: number,
): {
  nextPits: number[];
  nextTurn: MancalaPlayer;
  steps: MancalaStep[];
  landingPit: number;
  extraTurn: boolean;
  capturedAmount: number;
  capturedFromPit: number | null;
  sweptRemaining: boolean;
  finished: boolean;
} | null {
  if (!isOwnPit(actor, pitIdx) || pits[pitIdx] <= 0) return null;

  const nextPits = pits.slice();
  const stonesPicked = nextPits[pitIdx];
  nextPits[pitIdx] = 0;

  const skipStore = opponentStoreIndex(actor);
  const myStore = ownStoreIndex(actor);
  const steps: MancalaStep[] = [];
  let cursor = pitIdx;

  for (let s = 0; s < stonesPicked; s++) {
    cursor = (cursor + 1) % BOARD_SIZE;
    if (cursor === skipStore) {
      cursor = (cursor + 1) % BOARD_SIZE;
    }
    nextPits[cursor]++;
    steps.push({
      pit: cursor,
      stonesAfter: nextPits[cursor],
      isFinal: s === stonesPicked - 1,
    });
  }

  const landingPit = cursor;
  const extraTurn = landingPit === myStore;

  // Classic Kalah capture: landing in an empty pit on own side when opposite pit > 0
  let capturedAmount = 0;
  let capturedFromPit: number | null = null;
  if (!extraTurn && isOwnPit(actor, landingPit) && nextPits[landingPit] === 1) {
    const opp = oppositePitIndex(landingPit);
    if (nextPits[opp] > 0) {
      capturedAmount = nextPits[opp] + 1;
      capturedFromPit = opp;
      nextPits[myStore] += capturedAmount;
      nextPits[opp] = 0;
      nextPits[landingPit] = 0;
    }
  }

  // Check if either side has no stones left -> sweep remaining side into its owner's store
  let playerSide = 0;
  for (let i = 0; i <= 5; i++) playerSide += nextPits[i];
  let botSide = 0;
  for (let i = 7; i <= 12; i++) botSide += nextPits[i];

  let finished = false;
  let sweptRemaining = false;
  if (playerSide === 0 || botSide === 0) {
    finished = true;
    if (playerSide > 0 || botSide > 0) sweptRemaining = true;
    if (playerSide > 0) {
      nextPits[PLAYER_STORE] += playerSide;
      for (let i = 0; i <= 5; i++) nextPits[i] = 0;
    }
    if (botSide > 0) {
      nextPits[BOT_STORE] += botSide;
      for (let i = 7; i <= 12; i++) nextPits[i] = 0;
    }
  }

  const nextTurn: MancalaPlayer =
    finished || extraTurn ? actor : actor === "player" ? "bot" : "player";

  return {
    nextPits,
    nextTurn,
    steps,
    landingPit,
    extraTurn: !finished && extraTurn,
    capturedAmount,
    capturedFromPit,
    sweptRemaining,
    finished,
  };
}

export function previewPlayerPit(
  state: MancalaState,
  pitIdx: number,
): { landingPit: number; extraTurn: boolean; capturedAmount: number } | null {
  if (state.finished || state.turn !== "player") return null;
  const sim = simulatePitsMove(state.pits, "player", pitIdx);
  if (!sim) return null;
  return {
    landingPit: sim.landingPit,
    extraTurn: sim.extraTurn,
    capturedAmount: sim.capturedAmount,
  };
}

function pushLog(
  state: MancalaState,
  message: string,
  tone: MancalaLogEntry["tone"],
  badge?: string,
): void {
  state.log.unshift({
    id: state.nextLogId++,
    message,
    tone,
    badge,
  });
  if (state.log.length > 40) state.log.length = 40;
}

export function applyMancalaMove(
  state: MancalaState,
  pitIdx: number,
): MancalaMoveOutcome {
  const actor = state.turn;
  const emptyOutcome: MancalaMoveOutcome = {
    ok: false,
    actor,
    sourcePit: pitIdx,
    stonesPicked: 0,
    steps: [],
    landingPit: pitIdx,
    extraTurn: false,
    capturedAmount: 0,
    capturedFromPit: null,
    sweptRemaining: false,
    finished: state.finished,
  };
  if (state.finished) return emptyOutcome;

  const stonesPicked = state.pits[pitIdx];
  const sim = simulatePitsMove(state.pits, actor, pitIdx);
  if (!sim) return emptyOutcome;

  // Save snapshot before applying human move (or any move for full ply undo)
  state.history.push({
    pits: state.pits.slice(),
    turn: state.turn,
    moveCount: state.moveCount,
    lastPit: state.lastPit,
    lastLanding: state.lastLanding,
    lastCaptured: state.lastCaptured,
    lastExtraTurn: state.lastExtraTurn,
  });

  state.pits = sim.nextPits;
  state.turn = sim.nextTurn;
  state.moveCount++;
  state.lastPit = pitIdx;
  state.lastLanding = sim.landingPit;
  state.lastCaptured = sim.capturedAmount > 0;
  state.lastExtraTurn = sim.extraTurn;
  state.finished = sim.finished;

  if (sim.finished) {
    const pScore = state.pits[PLAYER_STORE];
    const bScore = state.pits[BOT_STORE];
    state.winner = pScore > bScore ? "player" : bScore > pScore ? "bot" : "draw";
  } else {
    state.winner = null;
  }

  const who = actor === "player" ? "You" : "Bot";
  const fromLbl = pitLabel(actor, pitIdx);
  if (sim.capturedAmount > 0) {
    pushLog(
      state,
      `${who} sowed ${fromLbl} (${stonesPicked}) and captured!`,
      actor,
      `+${sim.capturedAmount}`,
    );
  } else if (sim.extraTurn) {
    pushLog(
      state,
      `${who} sowed ${fromLbl} (${stonesPicked}) → Store`,
      actor,
      "FREE TURN",
    );
  } else {
    pushLog(state, `${who} sowed ${fromLbl} (${stonesPicked}).`, actor);
  }

  if (sim.finished) {
    const pScore = state.pits[PLAYER_STORE];
    const bScore = state.pits[BOT_STORE];
    pushLog(
      state,
      state.winner === "player"
        ? `Match complete! You win ${pScore}–${bScore}.`
        : state.winner === "bot"
          ? `Match complete! Bot wins ${bScore}–${pScore}.`
          : `Match tied ${pScore}–${bScore}!`,
      "system",
    );
  }

  return {
    ok: true,
    actor,
    sourcePit: pitIdx,
    stonesPicked,
    steps: sim.steps,
    landingPit: sim.landingPit,
    extraTurn: sim.extraTurn,
    capturedAmount: sim.capturedAmount,
    capturedFromPit: sim.capturedFromPit,
    sweptRemaining: sim.sweptRemaining,
    finished: sim.finished,
  };
}

export function undoToPlayerTurn(state: MancalaState): boolean {
  if (state.history.length === 0) return false;
  while (state.history.length > 0) {
    const snap = state.history.pop()!;
    state.pits = snap.pits.slice();
    state.turn = snap.turn;
    state.moveCount = snap.moveCount;
    state.lastPit = snap.lastPit;
    state.lastLanding = snap.lastLanding;
    state.lastCaptured = snap.lastCaptured;
    state.lastExtraTurn = snap.lastExtraTurn;
    state.finished = false;
    state.winner = null;
    if (snap.turn === "player") break;
  }
  pushLog(state, "Undid last turn.", "system");
  return true;
}

// =====================================================================
// Bot Engine (Alpha-Beta Search with Move Ordering & Extra-Turn Chains)
// =====================================================================

function evaluateBoard(pits: readonly number[], finished: boolean): number {
  const storeDiff = pits[BOT_STORE] - pits[PLAYER_STORE];
  if (finished) {
    if (storeDiff > 0) return 10000 + storeDiff;
    if (storeDiff < 0) return -10000 + storeDiff;
    return 0;
  }

  let botSide = 0;
  let botCaptures = 0;
  let botExtraTurns = 0;
  for (let i = 7; i <= 12; i++) {
    const s = pits[i];
    botSide += s;
    if (s > 0 && i + s === BOT_STORE) botExtraTurns++;
    if (s === 0 && pits[oppositePitIndex(i)] > 0) {
      botCaptures += pits[oppositePitIndex(i)] * 0.25;
    }
  }

  let playerSide = 0;
  let playerExtraTurns = 0;
  for (let i = 0; i <= 5; i++) {
    const s = pits[i];
    playerSide += s;
    if (s > 0 && i + s === PLAYER_STORE) playerExtraTurns++;
  }

  return (
    storeDiff * 12 +
    (botSide - playerSide) * 1.4 +
    (botExtraTurns - playerExtraTurns) * 3.5 +
    botCaptures
  );
}

function alphabeta(
  pits: readonly number[],
  turn: MancalaPlayer,
  depth: number,
  alpha: number,
  beta: number,
  finished: boolean,
): number {
  if (finished || depth <= 0) {
    return evaluateBoard(pits, finished);
  }

  const legal = getLegalPits(pits, turn);
  if (legal.length === 0) {
    return evaluateBoard(pits, true);
  }

  // Order moves: iterate from closest-to-store pit first (favors extra turns early)
  const ordered = legal.slice().reverse();

  if (turn === "bot") {
    let best = -Infinity;
    for (const pit of ordered) {
      const sim = simulatePitsMove(pits, "bot", pit)!;
      const nextDepth = sim.extraTurn ? depth : depth - 1;
      const val = alphabeta(
        sim.nextPits,
        sim.nextTurn,
        nextDepth,
        alpha,
        beta,
        sim.finished,
      );
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  let best = Infinity;
  for (const pit of ordered) {
    const sim = simulatePitsMove(pits, "player", pit)!;
    const nextDepth = sim.extraTurn ? depth : depth - 1;
    const val = alphabeta(
      sim.nextPits,
      sim.nextTurn,
      nextDepth,
      alpha,
      beta,
      sim.finished,
    );
    if (val < best) best = val;
    if (best < beta) beta = best;
    if (alpha >= beta) break;
  }
  return best;
}

export function chooseBestMancalaMove(
  state: MancalaState,
  difficulty: MancalaDifficulty = "tactical",
): number | null {
  if (state.finished) return null;
  const actor = state.turn;
  const legal = getLegalPits(state.pits, actor);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0];

  const depth = difficulty === "casual" ? 2 : difficulty === "tactical" ? 5 : 8;
  const maximizing = actor === "bot";
  let bestMove = legal[legal.length - 1];
  let bestVal = maximizing ? -Infinity : Infinity;
  let alpha = -Infinity;
  let beta = Infinity;

  // Iterate reverse (rightmost pits first -> evaluates quick store hits early)
  const ordered = legal.slice().reverse();
  for (const pit of ordered) {
    const sim = simulatePitsMove(state.pits, actor, pit)!;
    const nextDepth = sim.extraTurn ? depth : depth - 1;
    let val = alphabeta(
      sim.nextPits,
      sim.nextTurn,
      nextDepth,
      alpha,
      beta,
      sim.finished,
    );
    if (difficulty === "casual") {
      // Slight tactical softening for Casual
      val += (Math.random() - 0.5) * 14;
    }
    if (maximizing) {
      if (val > bestVal) {
        bestVal = val;
        bestMove = pit;
      }
      if (bestVal > alpha) alpha = bestVal;
    } else {
      if (val < bestVal) {
        bestVal = val;
        bestMove = pit;
      }
      if (bestVal < beta) beta = bestVal;
    }
  }
  return bestMove;
}
