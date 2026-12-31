import { randomInt } from "./card_utils";

export type MineDifficulty = "beginner" | "intermediate" | "expert";
export type MineStatus = "ready" | "playing" | "won" | "lost";

export interface DifficultyConfig {
  id: MineDifficulty;
  label: string;
  rows: number;
  cols: number;
  mines: number;
}

export const MINE_DIFFICULTIES: Record<MineDifficulty, DifficultyConfig> = {
  beginner: { id: "beginner", label: "Beginner (9×9)", rows: 9, cols: 9, mines: 10 },
  intermediate: {
    id: "intermediate",
    label: "Intermediate (16×16)",
    rows: 16,
    cols: 16,
    mines: 40,
  },
  expert: { id: "expert", label: "Expert (30×16)", rows: 16, cols: 30, mines: 99 },
};

export interface MineCell {
  index: number;
  row: number;
  col: number;
  isMine: boolean;
  adjacent: number;
  revealed: boolean;
  flagged: boolean;
  exploded: boolean;
  wrongFlag: boolean;
}

export interface MinesweeperState {
  difficulty: MineDifficulty;
  rows: number;
  cols: number;
  totalMines: number;
  status: MineStatus;
  cells: MineCell[];
  minesPlaced: boolean;
  revealedCount: number;
  flaggedCount: number;
  hintIndex: number | null;
}

export interface MineActionResult {
  changed: number[];
  started: boolean;
  statusChanged: boolean;
  won: boolean;
  lost: boolean;
}

export function createMinesweeperGame(
  difficulty: MineDifficulty = "beginner",
): MinesweeperState {
  const cfg = MINE_DIFFICULTIES[difficulty];
  const total = cfg.rows * cfg.cols;
  const cells: MineCell[] = Array.from({ length: total }, (_, index) => ({
    index,
    row: Math.floor(index / cfg.cols),
    col: index % cfg.cols,
    isMine: false,
    adjacent: 0,
    revealed: false,
    flagged: false,
    exploded: false,
    wrongFlag: false,
  }));

  return {
    difficulty,
    rows: cfg.rows,
    cols: cfg.cols,
    totalMines: cfg.mines,
    status: "ready",
    cells,
    minesPlaced: false,
    revealedCount: 0,
    flaggedCount: 0,
    hintIndex: null,
  };
}

export function getNeighborIndices(
  rows: number,
  cols: number,
  index: number,
): number[] {
  const r = Math.floor(index / cols);
  const c = index % cols;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    const nr = r + dr;
    if (nr < 0 || nr >= rows) continue;
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nc = c + dc;
      if (nc < 0 || nc >= cols) continue;
      out.push(nr * cols + nc);
    }
  }
  return out;
}

export function recomputeAdjacents(state: MinesweeperState): void {
  const { rows, cols, cells } = state;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].isMine) {
      cells[i].adjacent = 0;
      continue;
    }
    let count = 0;
    const neighbors = getNeighborIndices(rows, cols, i);
    for (const n of neighbors) {
      if (cells[n].isMine) count++;
    }
    cells[i].adjacent = count;
  }
}

function placeMinesSafely(
  state: MinesweeperState,
  safeIndex: number,
  customMineIndices?: number[],
): void {
  if (customMineIndices) {
    for (const idx of customMineIndices) {
      if (idx >= 0 && idx < state.cells.length) {
        state.cells[idx].isMine = true;
      }
    }
    state.totalMines = customMineIndices.length;
    state.minesPlaced = true;
    recomputeAdjacents(state);
    return;
  }

  const excluded = new Set<number>([
    safeIndex,
    ...getNeighborIndices(state.rows, state.cols, safeIndex),
  ]);
  const pool: number[] = [];
  for (let i = 0; i < state.cells.length; i++) {
    if (!excluded.has(i)) pool.push(i);
  }
  // Fallback if board is tiny
  if (pool.length < state.totalMines) {
    for (const idx of excluded) {
      if (idx !== safeIndex && !pool.includes(idx)) pool.push(idx);
    }
  }

  for (let i = pool.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  for (let k = 0; k < state.totalMines && k < pool.length; k++) {
    state.cells[pool[k]].isMine = true;
  }
  state.minesPlaced = true;
  recomputeAdjacents(state);
}

export function createDeterministicMinesweeper(
  rows: number,
  cols: number,
  mineIndices: number[],
): MinesweeperState {
  const cells: MineCell[] = Array.from({ length: rows * cols }, (_, index) => ({
    index,
    row: Math.floor(index / cols),
    col: index % cols,
    isMine: false,
    adjacent: 0,
    revealed: false,
    flagged: false,
    exploded: false,
    wrongFlag: false,
  }));
  const state: MinesweeperState = {
    difficulty: "beginner",
    rows,
    cols,
    totalMines: mineIndices.length,
    status: "ready",
    cells,
    minesPlaced: false,
    revealedCount: 0,
    flaggedCount: 0,
    hintIndex: null,
  };
  placeMinesSafely(state, -1, mineIndices);
  return state;
}

function finalizeWin(state: MinesweeperState, changedSet: Set<number>): void {
  state.status = "won";
  state.hintIndex = null;
  for (const cell of state.cells) {
    if (cell.isMine && !cell.flagged) {
      cell.flagged = true;
      state.flaggedCount++;
      changedSet.add(cell.index);
    }
  }
}

function finalizeLoss(
  state: MinesweeperState,
  triggerIndices: number[],
  changedSet: Set<number>,
): void {
  state.status = "lost";
  state.hintIndex = null;
  for (const idx of triggerIndices) {
    state.cells[idx].exploded = true;
    state.cells[idx].revealed = true;
    changedSet.add(idx);
  }
  for (const cell of state.cells) {
    if (cell.isMine && !cell.flagged && !cell.revealed) {
      cell.revealed = true;
      changedSet.add(cell.index);
    } else if (!cell.isMine && cell.flagged) {
      cell.wrongFlag = true;
      changedSet.add(cell.index);
    }
  }
}

function floodReveal(
  state: MinesweeperState,
  startIndices: number[],
): { changed: number[]; won: boolean; lost: boolean } {
  const { rows, cols, cells } = state;
  const changedSet = new Set<number>();
  const exploded: number[] = [];
  const queue: number[] = [];

  for (const idx of startIndices) {
    const cell = cells[idx];
    if (!cell || cell.revealed || cell.flagged) continue;
    if (cell.isMine) {
      exploded.push(idx);
      continue;
    }
    queue.push(idx);
  }

  if (exploded.length > 0) {
    finalizeLoss(state, exploded, changedSet);
    return { changed: Array.from(changedSet), won: false, lost: true };
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const cell = cells[cur];
    if (cell.revealed || cell.flagged || cell.isMine) continue;
    cell.revealed = true;
    state.revealedCount++;
    changedSet.add(cur);

    if (cell.adjacent === 0) {
      const neighbors = getNeighborIndices(rows, cols, cur);
      for (const n of neighbors) {
        const nCell = cells[n];
        if (!nCell.revealed && !nCell.flagged && !nCell.isMine) {
          queue.push(n);
        }
      }
    }
  }

  const safeTotal = cells.length - state.totalMines;
  const won = state.revealedCount >= safeTotal;
  if (won) {
    finalizeWin(state, changedSet);
  }

  return { changed: Array.from(changedSet), won, lost: false };
}

function consumeHintIntoChanged(
  state: MinesweeperState,
  changed: number[],
): void {
  if (state.hintIndex === null) return;
  const oldHint = state.hintIndex;
  state.hintIndex = null;
  if (!changed.includes(oldHint)) changed.push(oldHint);
}

export function revealCell(
  state: MinesweeperState,
  index: number,
): MineActionResult {
  const noOp: MineActionResult = {
    changed: [],
    started: false,
    statusChanged: false,
    won: false,
    lost: false,
  };
  if (state.status === "won" || state.status === "lost") return noOp;
  const cell = state.cells[index];
  if (!cell || cell.revealed || cell.flagged) return noOp;

  const prevStatus = state.status;
  let started = false;
  if (!state.minesPlaced) {
    placeMinesSafely(state, index);
  }
  if (state.status === "ready") {
    state.status = "playing";
    started = true;
  }

  const { changed, won, lost } = floodReveal(state, [index]);
  consumeHintIntoChanged(state, changed);

  return {
    changed,
    started,
    statusChanged: state.status !== prevStatus,
    won,
    lost,
  };
}

export function toggleFlag(
  state: MinesweeperState,
  index: number,
): { changed: number[] } {
  if (state.status === "won" || state.status === "lost") return { changed: [] };
  const cell = state.cells[index];
  if (!cell || cell.revealed) return { changed: [] };

  cell.flagged = !cell.flagged;
  state.flaggedCount += cell.flagged ? 1 : -1;

  const changed = [index];
  consumeHintIntoChanged(state, changed);
  return { changed };
}

export function chordCell(
  state: MinesweeperState,
  index: number,
): MineActionResult {
  const noOp: MineActionResult = {
    changed: [],
    started: false,
    statusChanged: false,
    won: false,
    lost: false,
  };
  if (state.status !== "playing") return noOp;
  const cell = state.cells[index];
  if (!cell || !cell.revealed || cell.adjacent <= 0) return noOp;

  const neighbors = getNeighborIndices(state.rows, state.cols, index);
  let flagCount = 0;
  const targets: number[] = [];
  for (const n of neighbors) {
    if (state.cells[n].flagged) flagCount++;
    else if (!state.cells[n].revealed) targets.push(n);
  }
  if (flagCount !== cell.adjacent || targets.length === 0) return noOp;

  const prevStatus = state.status;
  const { changed, won, lost } = floodReveal(state, targets);
  consumeHintIntoChanged(state, changed);

  return {
    changed,
    started: false,
    statusChanged: state.status !== prevStatus,
    won,
    lost,
  };
}

export interface MineHint {
  index: number;
  kind: "reveal" | "flag";
  reason: string;
}

/**
 * Finds a logical single-cell deduction first (safe reveal or certain mine),
 * then falls back to picking a safe covered square if mines are already placed.
 */
export function findMinesweeperHint(state: MinesweeperState): MineHint | null {
  if (state.status === "won" || state.status === "lost") return null;
  if (!state.minesPlaced) {
    const center = Math.floor(state.rows / 2) * state.cols + Math.floor(state.cols / 2);
    return { index: center, kind: "reveal", reason: "Open the center cell safely." };
  }

  for (const cell of state.cells) {
    if (!cell.revealed || cell.adjacent === 0) continue;
    const neighbors = getNeighborIndices(state.rows, state.cols, cell.index);
    const hidden: number[] = [];
    let flags = 0;
    for (const n of neighbors) {
      if (state.cells[n].flagged) flags++;
      else if (!state.cells[n].revealed) hidden.push(n);
    }
    if (hidden.length === 0) continue;
    if (flags === cell.adjacent) {
      return {
        index: hidden[0],
        kind: "reveal",
        reason: `Safe square deduced around (${cell.row + 1}, ${cell.col + 1}).`,
      };
    }
    if (flags + hidden.length === cell.adjacent) {
      return {
        index: hidden[0],
        kind: "flag",
        reason: `Mine deduced adjacent to (${cell.row + 1}, ${cell.col + 1}).`,
      };
    }
  }

  // Fallback: unrevealed non-mine cell (preferring adjacent to revealed frontier)
  const frontierSafe: number[] = [];
  const otherSafe: number[] = [];
  for (const cell of state.cells) {
    if (cell.revealed || cell.flagged || cell.isMine) continue;
    const adjRevealed = getNeighborIndices(state.rows, state.cols, cell.index).some(
      (n) => state.cells[n].revealed,
    );
    if (adjRevealed) frontierSafe.push(cell.index);
    else otherSafe.push(cell.index);
  }
  const pool = frontierSafe.length > 0 ? frontierSafe : otherSafe;
  if (pool.length === 0) return null;
  return {
    index: pool[randomInt(pool.length)],
    kind: "reveal",
    reason: "Guaranteed safe square highlighted.",
  };
}
