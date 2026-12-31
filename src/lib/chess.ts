export type PieceColor = "w" | "b";
export type PieceType = "K" | "Q" | "R" | "B" | "N" | "P";
export type PromoType = "Q" | "R" | "B" | "N";
export type ChessDifficulty = "casual" | "club" | "master";

export interface ChessPiece {
  color: PieceColor;
  type: PieceType;
}

export interface CastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface ChessMove {
  from: number; // 0..63
  to: number; // 0..63
  piece: ChessPiece;
  captured?: ChessPiece;
  promotion?: PromoType;
  isCastle?: "K" | "Q";
  isEnPassant?: boolean;
}

export interface ChessMoveRecord {
  move: ChessMove;
  san: string;
  color: PieceColor;
  moveNumber: number;
}

export type ChessStatus =
  | "playing"
  | "checkmate"
  | "stalemate"
  | "draw_repetition"
  | "draw_fifty"
  | "draw_insufficient";

interface ChessSnapshot {
  board: Array<ChessPiece | null>;
  turn: PieceColor;
  castling: CastlingRights;
  enPassant: number;
  halfmoveClock: number;
  fullmoveNumber: number;
  capturedByWhite: ChessPiece[];
  capturedByBlack: ChessPiece[];
  moveHistory: ChessMoveRecord[];
  positionKeysStack: string[];
  status: ChessStatus;
  winner: PieceColor | null;
}

export interface ChessState {
  board: Array<ChessPiece | null>; // 64 squares: 0=a8 .. 63=h1
  turn: PieceColor;
  humanColor: PieceColor;
  difficulty: ChessDifficulty;
  castling: CastlingRights;
  enPassant: number; // target square index or -1
  halfmoveClock: number;
  fullmoveNumber: number;
  capturedByWhite: ChessPiece[];
  capturedByBlack: ChessPiece[];
  moveHistory: ChessMoveRecord[];
  positionCounts: Map<string, number>;
  positionKeysStack: string[];
  history: ChessSnapshot[];
  status: ChessStatus;
  winner: PieceColor | null;
}

export const PIECE_VALUES: Record<PieceType, number> = {
  P: 100,
  N: 320,
  B: 330,
  R: 500,
  Q: 900,
  K: 20000,
};

const FILES = "abcdefgh";

export function squareName(sq: number): string {
  const r = Math.floor(sq / 8);
  const c = sq % 8;
  return `${FILES[c]}${8 - r}`;
}

export function pieceImageFile(piece: ChessPiece): string {
  return `${piece.color}${piece.type}.png`;
}

export function pieceDisplayName(piece: ChessPiece): string {
  const names: Record<PieceType, string> = {
    K: "King",
    Q: "Queen",
    R: "Rook",
    B: "Bishop",
    N: "Knight",
    P: "Pawn",
  };
  return `${piece.color === "w" ? "White" : "Black"} ${names[piece.type]}`;
}

export function otherColor(c: PieceColor): PieceColor {
  return c === "w" ? "b" : "w";
}

function cloneBoard(b: Array<ChessPiece | null>): Array<ChessPiece | null> {
  return b.map((p) => (p ? { ...p } : null));
}

function parseStartBoard(): Array<ChessPiece | null> {
  const back: PieceType[] = ["R", "N", "B", "Q", "K", "B", "N", "R"];
  const board: Array<ChessPiece | null> = Array(64).fill(null);
  for (let c = 0; c < 8; c++) {
    board[c] = { color: "b", type: back[c] };
    board[8 + c] = { color: "b", type: "P" };
    board[48 + c] = { color: "w", type: "P" };
    board[56 + c] = { color: "w", type: back[c] };
  }
  return board;
}

function positionKey(
  board: Array<ChessPiece | null>,
  turn: PieceColor,
  castling: CastlingRights,
  enPassant: number,
): string {
  let bStr = "";
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    bStr += p ? (p.color === "w" ? p.type : p.type.toLowerCase()) : ".";
  }
  const cStr =
    (castling.wK ? "K" : "") +
    (castling.wQ ? "Q" : "") +
    (castling.bK ? "k" : "") +
    (castling.bQ ? "q" : "");
  // FIDE threefold repetition treats en-passant as relevant only if an opposing pawn could capture there
  let epKey = -1;
  if (enPassant !== -1) {
    const r = Math.floor(enPassant / 8);
    const c = enPassant % 8;
    const pawnRow = turn === "w" ? r + 1 : r - 1;
    if (pawnRow >= 0 && pawnRow < 8) {
      for (const dc of [-1, 1]) {
        const pc = c + dc;
        if (pc >= 0 && pc < 8) {
          const p = board[pawnRow * 8 + pc];
          if (p && p.color === turn && p.type === "P") {
            epKey = enPassant;
            break;
          }
        }
      }
    }
  }
  return `${bStr}|${turn}|${cStr}|${epKey}`;
}

export function createChessGame(
  humanColor: PieceColor = "w",
  difficulty: ChessDifficulty = "club",
): ChessState {
  const board = parseStartBoard();
  const castling: CastlingRights = { wK: true, wQ: true, bK: true, bQ: true };
  const initKey = positionKey(board, "w", castling, -1);
  const positionCounts = new Map<string, number>([[initKey, 1]]);

  return {
    board,
    turn: "w",
    humanColor,
    difficulty,
    castling,
    enPassant: -1,
    halfmoveClock: 0,
    fullmoveNumber: 1,
    capturedByWhite: [],
    capturedByBlack: [],
    moveHistory: [],
    positionCounts,
    positionKeysStack: [initKey],
    history: [],
    status: "playing",
    winner: null,
  };
}

// =====================================================================
// Attack & Move Generation
// =====================================================================

const KNIGHT_DELTAS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];
const KING_DELTAS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

export function isSquareAttacked(
  board: Array<ChessPiece | null>,
  sq: number,
  byColor: PieceColor,
): boolean {
  const r = Math.floor(sq / 8);
  const c = sq % 8;

  // Pawns
  const pawnDir = byColor === "w" ? 1 : -1; // pawn attacking sq sits at r + pawnDir
  const pr = r + pawnDir;
  if (pr >= 0 && pr < 8) {
    for (const dc of [-1, 1]) {
      const pc = c + dc;
      if (pc >= 0 && pc < 8) {
        const p = board[pr * 8 + pc];
        if (p && p.color === byColor && p.type === "P") return true;
      }
    }
  }

  // Knights
  for (const [dr, dc] of KNIGHT_DELTAS) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc];
      if (p && p.color === byColor && p.type === "N") return true;
    }
  }

  // Kings
  for (const [dr, dc] of KING_DELTAS) {
    const kr = r + dr;
    const kc = c + dc;
    if (kr >= 0 && kr < 8 && kc >= 0 && kc < 8) {
      const p = board[kr * 8 + kc];
      if (p && p.color === byColor && p.type === "K") return true;
    }
  }

  // Bishops / Queens (diagonals)
  for (const [dr, dc] of BISHOP_DIRS) {
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc];
      if (p) {
        if (p.color === byColor && (p.type === "B" || p.type === "Q")) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // Rooks / Queens (orthogonals)
  for (const [dr, dc] of ROOK_DIRS) {
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc];
      if (p) {
        if (p.color === byColor && (p.type === "R" || p.type === "Q")) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function findKingSquare(
  board: Array<ChessPiece | null>,
  color: PieceColor,
): number {
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (p && p.color === color && p.type === "K") return i;
  }
  return -1;
}

export function isInCheck(
  board: Array<ChessPiece | null>,
  color: PieceColor,
): boolean {
  const kSq = findKingSquare(board, color);
  if (kSq === -1) return false;
  return isSquareAttacked(board, kSq, otherColor(color));
}

function generatePseudoLegalMoves(
  board: Array<ChessPiece | null>,
  turn: PieceColor,
  castling: CastlingRights,
  enPassant: number,
  capturesOnly = false,
): ChessMove[] {
  const moves: ChessMove[] = [];
  const opp = otherColor(turn);

  for (let sq = 0; sq < 64; sq++) {
    const piece = board[sq];
    if (!piece || piece.color !== turn) continue;

    const r = Math.floor(sq / 8);
    const c = sq % 8;

    if (piece.type === "P") {
      const dir = turn === "w" ? -1 : 1;
      const startRow = turn === "w" ? 6 : 1;
      const promoRow = turn === "w" ? 0 : 7;

      // Forward pushes
      if (!capturesOnly) {
        const oneR = r + dir;
        if (oneR >= 0 && oneR < 8) {
          const oneSq = oneR * 8 + c;
          if (!board[oneSq]) {
            if (oneR === promoRow) {
              for (const promo of ["Q", "R", "B", "N"] as PromoType[]) {
                moves.push({ from: sq, to: oneSq, piece, promotion: promo });
              }
            } else {
              moves.push({ from: sq, to: oneSq, piece });
              if (r === startRow) {
                const twoSq = (r + dir * 2) * 8 + c;
                if (!board[twoSq]) {
                  moves.push({ from: sq, to: twoSq, piece });
                }
              }
            }
          }
        }
      }

      // Captures (including promotions & en passant)
      const capR = r + dir;
      if (capR >= 0 && capR < 8) {
        for (const dc of [-1, 1]) {
          const capC = c + dc;
          if (capC < 0 || capC >= 8) continue;
          const capSq = capR * 8 + capC;
          const target = board[capSq];
          if (target && target.color === opp) {
            if (capR === promoRow) {
              for (const promo of ["Q", "R", "B", "N"] as PromoType[]) {
                moves.push({ from: sq, to: capSq, piece, captured: target, promotion: promo });
              }
            } else {
              moves.push({ from: sq, to: capSq, piece, captured: target });
            }
          } else if (capSq === enPassant) {
            const epCaptured = board[r * 8 + capC];
            if (epCaptured && epCaptured.color === opp && epCaptured.type === "P") {
              moves.push({
                from: sq,
                to: capSq,
                piece,
                captured: epCaptured,
                isEnPassant: true,
              });
            }
          }
        }
      }
      continue;
    }

    if (piece.type === "N") {
      for (const [dr, dc] of KNIGHT_DELTAS) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
        const to = nr * 8 + nc;
        const target = board[to];
        if (!target) {
          if (!capturesOnly) moves.push({ from: sq, to, piece });
        } else if (target.color === opp) {
          moves.push({ from: sq, to, piece, captured: target });
        }
      }
      continue;
    }

    if (piece.type === "K") {
      for (const [dr, dc] of KING_DELTAS) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
        const to = nr * 8 + nc;
        const target = board[to];
        if (!target) {
          if (!capturesOnly) moves.push({ from: sq, to, piece });
        } else if (target.color === opp) {
          moves.push({ from: sq, to, piece, captured: target });
        }
      }

      // Castling
      if (!capturesOnly && !isSquareAttacked(board, sq, opp)) {
        if (turn === "w" && sq === 60) {
          if (
            castling.wK &&
            !board[61] &&
            !board[62] &&
            board[63]?.color === "w" &&
            board[63]?.type === "R" &&
            !isSquareAttacked(board, 61, "b") &&
            !isSquareAttacked(board, 62, "b")
          ) {
            moves.push({ from: 60, to: 62, piece, isCastle: "K" });
          }
          if (
            castling.wQ &&
            !board[59] &&
            !board[58] &&
            !board[57] &&
            board[56]?.color === "w" &&
            board[56]?.type === "R" &&
            !isSquareAttacked(board, 59, "b") &&
            !isSquareAttacked(board, 58, "b")
          ) {
            moves.push({ from: 60, to: 58, piece, isCastle: "Q" });
          }
        } else if (turn === "b" && sq === 4) {
          if (
            castling.bK &&
            !board[5] &&
            !board[6] &&
            board[7]?.color === "b" &&
            board[7]?.type === "R" &&
            !isSquareAttacked(board, 5, "w") &&
            !isSquareAttacked(board, 6, "w")
          ) {
            moves.push({ from: 4, to: 6, piece, isCastle: "K" });
          }
          if (
            castling.bQ &&
            !board[3] &&
            !board[2] &&
            !board[1] &&
            board[0]?.color === "b" &&
            board[0]?.type === "R" &&
            !isSquareAttacked(board, 3, "w") &&
            !isSquareAttacked(board, 2, "w")
          ) {
            moves.push({ from: 4, to: 2, piece, isCastle: "Q" });
          }
        }
      }
      continue;
    }

    // Sliders: B, R, Q
    const dirs =
      piece.type === "B"
        ? BISHOP_DIRS
        : piece.type === "R"
          ? ROOK_DIRS
          : [...BISHOP_DIRS, ...ROOK_DIRS];
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const to = nr * 8 + nc;
        const target = board[to];
        if (!target) {
          if (!capturesOnly) moves.push({ from: sq, to, piece });
        } else {
          if (target.color === opp) {
            moves.push({ from: sq, to, piece, captured: target });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  }

  return moves;
}

function applyRawMove(
  board: Array<ChessPiece | null>,
  move: ChessMove,
  castling: CastlingRights,
): { nextCastling: CastlingRights; nextEnPassant: number; undoData: { epCapturedSq: number; rookFrom: number; rookTo: number; prevTo: ChessPiece | null } } {
  const prevTo = board[move.to];
  const nextCastling = { ...castling };
  let nextEnPassant = -1;
  let epCapturedSq = -1;
  let rookFrom = -1;
  let rookTo = -1;

  board[move.from] = null;
  board[move.to] = move.promotion
    ? { color: move.piece.color, type: move.promotion }
    : move.piece;

  if (move.isEnPassant) {
    const rFrom = Math.floor(move.from / 8);
    const cTo = move.to % 8;
    epCapturedSq = rFrom * 8 + cTo;
    board[epCapturedSq] = null;
  } else if (move.isCastle === "K") {
    rookFrom = move.piece.color === "w" ? 63 : 7;
    rookTo = move.piece.color === "w" ? 61 : 5;
    board[rookTo] = board[rookFrom];
    board[rookFrom] = null;
  } else if (move.isCastle === "Q") {
    rookFrom = move.piece.color === "w" ? 56 : 0;
    rookTo = move.piece.color === "w" ? 59 : 3;
    board[rookTo] = board[rookFrom];
    board[rookFrom] = null;
  }

  if (move.piece.type === "P" && Math.abs(move.to - move.from) === 16) {
    nextEnPassant = (move.from + move.to) / 2;
  }

  // Update castling rights
  if (move.piece.type === "K") {
    if (move.piece.color === "w") {
      nextCastling.wK = false;
      nextCastling.wQ = false;
    } else {
      nextCastling.bK = false;
      nextCastling.bQ = false;
    }
  }
  if (move.from === 63 || move.to === 63) nextCastling.wK = false;
  if (move.from === 56 || move.to === 56) nextCastling.wQ = false;
  if (move.from === 7 || move.to === 7) nextCastling.bK = false;
  if (move.from === 0 || move.to === 0) nextCastling.bQ = false;

  return {
    nextCastling,
    nextEnPassant,
    undoData: { epCapturedSq, rookFrom, rookTo, prevTo },
  };
}

function revertRawMove(
  board: Array<ChessPiece | null>,
  move: ChessMove,
  undoData: { epCapturedSq: number; rookFrom: number; rookTo: number; prevTo: ChessPiece | null },
): void {
  board[move.from] = move.piece;
  board[move.to] = undoData.prevTo;
  if (undoData.epCapturedSq !== -1 && move.captured) {
    board[undoData.epCapturedSq] = move.captured;
  }
  if (undoData.rookFrom !== -1 && undoData.rookTo !== -1) {
    board[undoData.rookFrom] = board[undoData.rookTo];
    board[undoData.rookTo] = null;
  }
}

export function getLegalMovesForState(
  board: Array<ChessPiece | null>,
  turn: PieceColor,
  castling: CastlingRights,
  enPassant: number,
  capturesOnly = false,
): ChessMove[] {
  const pseudo = generatePseudoLegalMoves(board, turn, castling, enPassant, capturesOnly);
  const legal: ChessMove[] = [];
  for (const m of pseudo) {
    const { undoData } = applyRawMove(board, m, castling);
    const inChk = isInCheck(board, turn);
    revertRawMove(board, m, undoData);
    if (!inChk) legal.push(m);
  }
  return legal;
}

export function getLegalMoves(state: ChessState): ChessMove[] {
  if (state.status !== "playing") return [];
  return getLegalMovesForState(
    state.board,
    state.turn,
    state.castling,
    state.enPassant,
  );
}

export function hasInsufficientMaterial(board: Array<ChessPiece | null>): boolean {
  const nonKings: Array<{ piece: ChessPiece; sq: number }> = [];
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (p && p.type !== "K") {
      if (p.type === "P" || p.type === "R" || p.type === "Q") return false;
      nonKings.push({ piece: p, sq: i });
    }
  }
  if (nonKings.length <= 1) return true; // K vs K, K+N vs K, K+B vs K
  if (nonKings.length === 2) {
    const [a, b] = nonKings;
    if (a.piece.type === "B" && b.piece.type === "B" && a.piece.color !== b.piece.color) {
      const ca = (Math.floor(a.sq / 8) + (a.sq % 8)) % 2;
      const cb = (Math.floor(b.sq / 8) + (b.sq % 8)) % 2;
      return ca === cb; // same-colored bishops
    }
  }
  return false;
}

function formatMoveSAN(
  boardBefore: Array<ChessPiece | null>,
  allLegal: ChessMove[],
  move: ChessMove,
  isCheckAfter: boolean,
  isMateAfter: boolean,
): string {
  if (move.isCastle === "K") {
    return `O-O${isMateAfter ? "#" : isCheckAfter ? "+" : ""}`;
  }
  if (move.isCastle === "Q") {
    return `O-O-O${isMateAfter ? "#" : isCheckAfter ? "+" : ""}`;
  }

  let san = "";
  const isCapture = Boolean(move.captured || move.isEnPassant);
  if (move.piece.type === "P") {
    if (isCapture) {
      san += FILES[move.from % 8] + "x";
    }
    san += squareName(move.to);
    if (move.promotion) {
      san += "=" + move.promotion;
    }
  } else {
    san += move.piece.type;
    // Disambiguation among other legal moves of same piece type to same target square
    const peers = allLegal.filter(
      (m) =>
        m.from !== move.from &&
        m.to === move.to &&
        m.piece.type === move.piece.type,
    );
    if (peers.length > 0) {
      const sameFile = peers.some((m) => m.from % 8 === move.from % 8);
      const sameRank = peers.some((m) => Math.floor(m.from / 8) === Math.floor(move.from / 8));
      if (!sameFile) {
        san += FILES[move.from % 8];
      } else if (!sameRank) {
        san += String(8 - Math.floor(move.from / 8));
      } else {
        san += squareName(move.from);
      }
    }
    if (isCapture) san += "x";
    san += squareName(move.to);
  }

  if (isMateAfter) san += "#";
  else if (isCheckAfter) san += "+";
  // Reference boardBefore cleanly to avoid unused warning if kept
  void boardBefore;
  return san;
}

export function makeChessMove(state: ChessState, move: ChessMove): boolean {
  if (state.status !== "playing") return false;
  const allLegal = getLegalMoves(state);
  const matched = allLegal.find(
    (m) =>
      m.from === move.from &&
      m.to === move.to &&
      (m.promotion ?? null) === (move.promotion ?? null),
  );
  if (!matched) return false;

  // Save snapshot for Undo
  state.history.push({
    board: cloneBoard(state.board),
    turn: state.turn,
    castling: { ...state.castling },
    enPassant: state.enPassant,
    halfmoveClock: state.halfmoveClock,
    fullmoveNumber: state.fullmoveNumber,
    capturedByWhite: state.capturedByWhite.map((p) => ({ ...p })),
    capturedByBlack: state.capturedByBlack.map((p) => ({ ...p })),
    moveHistory: state.moveHistory.slice(),
    positionKeysStack: state.positionKeysStack.slice(),
    status: state.status,
    winner: state.winner,
  });

  const mover = state.turn;
  const opp = otherColor(mover);
  const boardBefore = cloneBoard(state.board);

  const { nextCastling, nextEnPassant } = applyRawMove(
    state.board,
    matched,
    state.castling,
  );
  state.castling = nextCastling;
  state.enPassant = nextEnPassant;

  if (matched.captured) {
    if (mover === "w") state.capturedByWhite.push({ ...matched.captured });
    else state.capturedByBlack.push({ ...matched.captured });
  }

  if (matched.piece.type === "P" || matched.captured) {
    state.halfmoveClock = 0;
  } else {
    state.halfmoveClock++;
  }

  if (mover === "b") state.fullmoveNumber++;
  state.turn = opp;

  const key = positionKey(state.board, state.turn, state.castling, state.enPassant);
  state.positionKeysStack.push(key);
  const count = (state.positionCounts.get(key) ?? 0) + 1;
  state.positionCounts.set(key, count);

  const oppLegal = getLegalMovesForState(
    state.board,
    state.turn,
    state.castling,
    state.enPassant,
  );
  const oppInCheck = isInCheck(state.board, opp);
  const oppMate = oppInCheck && oppLegal.length === 0;

  const san = formatMoveSAN(boardBefore, allLegal, matched, oppInCheck, oppMate);
  state.moveHistory.push({
    move: matched,
    san,
    color: mover,
    moveNumber: mover === "w" ? state.fullmoveNumber : state.fullmoveNumber - 1,
  });

  if (oppMate) {
    state.status = "checkmate";
    state.winner = mover;
  } else if (oppLegal.length === 0) {
    state.status = "stalemate";
  } else if (hasInsufficientMaterial(state.board)) {
    state.status = "draw_insufficient";
  } else if (count >= 3) {
    state.status = "draw_repetition";
  } else if (state.halfmoveClock >= 100) {
    state.status = "draw_fifty";
  }

  return true;
}

export function undoChessMove(state: ChessState, plies = 1): boolean {
  let undone = false;
  for (let i = 0; i < plies; i++) {
    const snap = state.history.pop();
    if (!snap) break;

    const removedKey = state.positionKeysStack.pop();
    if (removedKey) {
      const prevCnt = state.positionCounts.get(removedKey) ?? 1;
      if (prevCnt <= 1) state.positionCounts.delete(removedKey);
      else state.positionCounts.set(removedKey, prevCnt - 1);
    }

    state.board = snap.board;
    state.turn = snap.turn;
    state.castling = snap.castling;
    state.enPassant = snap.enPassant;
    state.halfmoveClock = snap.halfmoveClock;
    state.fullmoveNumber = snap.fullmoveNumber;
    state.capturedByWhite = snap.capturedByWhite;
    state.capturedByBlack = snap.capturedByBlack;
    state.moveHistory = snap.moveHistory;
    state.positionKeysStack = snap.positionKeysStack;
    state.status = snap.status;
    state.winner = snap.winner;
    undone = true;
  }
  return undone;
}

export function materialBalance(state: ChessState): number {
  let score = 0;
  for (const p of state.board) {
    if (!p || p.type === "K") continue;
    score += p.color === "w" ? PIECE_VALUES[p.type] : -PIECE_VALUES[p.type];
  }
  return Math.round(score / 100);
}

// =====================================================================
// Alpha-Beta + Quiescence Chess Bot AI
// =====================================================================

// Piece-square tables from White's perspective (index 0 = a8 .. 63 = h1)
const PST_PAWN = [
  0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
   5,  5, 10, 27, 27, 10,  5,  5,
   0,  0,  0, 24, 24,  0,  0,  0,
   5, -5,-10,  0,  0,-10, -5,  5,
   5, 10, 10,-22,-22, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0,
];

const PST_KNIGHT = [
 -50,-40,-30,-30,-30,-30,-40,-50,
 -40,-20,  0,  0,  0,  0,-20,-40,
 -30,  0, 10, 15, 15, 10,  0,-30,
 -30,  5, 15, 20, 20, 15,  5,-30,
 -30,  0, 15, 20, 20, 15,  0,-30,
 -30,  5, 10, 15, 15, 10,  5,-30,
 -40,-20,  0,  5,  5,  0,-20,-40,
 -50,-40,-30,-30,-30,-30,-40,-50,
];

const PST_BISHOP = [
 -20,-10,-10,-10,-10,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  5, 10, 10,  5,  0,-10,
 -10,  5,  5, 10, 10,  5,  5,-10,
 -10,  0, 10, 10, 10, 10,  0,-10,
 -10, 10, 10, 10, 10, 10, 10,-10,
 -10,  5,  0,  0,  0,  0,  5,-10,
 -20,-10,-10,-10,-10,-10,-10,-20,
];

const PST_ROOK = [
  0,  0,  0,  0,  0,  0,  0,  0,
  5, 12, 12, 12, 12, 12, 12,  5,
 -5,  0,  0,  0,  0,  0,  0, -5,
 -5,  0,  0,  0,  0,  0,  0, -5,
 -5,  0,  0,  0,  0,  0,  0, -5,
 -5,  0,  0,  0,  0,  0,  0, -5,
 -5,  0,  0,  0,  0,  0,  0, -5,
  0,  0,  0,  6,  6,  0,  0,  0,
];

const PST_QUEEN = [
 -20,-10,-10, -5, -5,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  5,  5,  5,  5,  0,-10,
  -5,  0,  5,  5,  5,  5,  0, -5,
   0,  0,  5,  5,  5,  5,  0, -5,
 -10,  5,  5,  5,  5,  5,  0,-10,
 -10,  0,  5,  0,  0,  0,  0,-10,
 -20,-10,-10, -5, -5,-10,-10,-20,
];

const PST_KING_MID = [
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -20,-30,-30,-40,-40,-30,-30,-20,
 -10,-20,-20,-20,-20,-20,-20,-10,
  20, 20,  0,  0,  0,  0, 20, 20,
  20, 30, 10,  0,  0, 10, 30, 20,
];

const PST_KING_END = [
 -50,-40,-30,-20,-20,-30,-40,-50,
 -30,-20,-10,  0,  0,-10,-20,-30,
 -30,-10, 20, 30, 30, 20,-10,-30,
 -30,-10, 30, 40, 40, 30,-10,-30,
 -30,-10, 30, 40, 40, 30,-10,-30,
 -30,-10, 20, 30, 30, 20,-10,-30,
 -30,-30,  0,  0,  0,  0,-30,-30,
 -50,-30,-30,-30,-30,-30,-30,-50,
];

function mirrorSq(sq: number): number {
  const r = Math.floor(sq / 8);
  const c = sq % 8;
  return (7 - r) * 8 + c;
}

function evaluateBoard(board: Array<ChessPiece | null>, perspective: PieceColor): number {
  let nonKingMat = 0;
  let wBishops = 0;
  let bBishops = 0;

  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (!p || p.type === "K") continue;
    if (p.type !== "P") nonKingMat += PIECE_VALUES[p.type];
    if (p.type === "B") {
      if (p.color === "w") wBishops++;
      else bBishops++;
    }
  }
  const isEndgame = nonKingMat <= 2600;

  let whiteScore = 0;
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (!p) continue;
    const pstIdx = p.color === "w" ? i : mirrorSq(i);
    let val = PIECE_VALUES[p.type];

    if (p.type === "P") val += PST_PAWN[pstIdx];
    else if (p.type === "N") val += PST_KNIGHT[pstIdx];
    else if (p.type === "B") val += PST_BISHOP[pstIdx];
    else if (p.type === "R") val += PST_ROOK[pstIdx];
    else if (p.type === "Q") val += PST_QUEEN[pstIdx];
    else val += isEndgame ? PST_KING_END[pstIdx] : PST_KING_MID[pstIdx];

    whiteScore += p.color === "w" ? val : -val;
  }

  if (wBishops >= 2) whiteScore += 30;
  if (bBishops >= 2) whiteScore -= 30;

  return perspective === "w" ? whiteScore : -whiteScore;
}

function scoreMoveOrder(m: ChessMove): number {
  let s = 0;
  if (m.captured) {
    // MVV-LVA
    s += 10 * PIECE_VALUES[m.captured.type] - PIECE_VALUES[m.piece.type];
  }
  if (m.promotion) {
    s += PIECE_VALUES[m.promotion];
  }
  if (m.isCastle) s += 60;
  return s;
}

function orderMoves(moves: ChessMove[]): ChessMove[] {
  return moves.sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));
}

const INF = 1_000_000;
const MATE_SCORE = 500_000;

function quiescence(
  board: Array<ChessPiece | null>,
  turn: PieceColor,
  castling: CastlingRights,
  enPassant: number,
  alpha: number,
  beta: number,
  qDepth: number,
): number {
  const standPat = evaluateBoard(board, turn);
  if (qDepth <= 0) return standPat;
  if (standPat >= beta) return beta;
  if (alpha < standPat) alpha = standPat;

  const captures = orderMoves(
    getLegalMovesForState(board, turn, castling, enPassant, true),
  );
  const opp = otherColor(turn);

  for (const m of captures) {
    const { nextCastling, nextEnPassant, undoData } = applyRawMove(board, m, castling);
    const score = -quiescence(board, opp, nextCastling, nextEnPassant, -beta, -alpha, qDepth - 1);
    revertRawMove(board, m, undoData);
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(
  board: Array<ChessPiece | null>,
  turn: PieceColor,
  castling: CastlingRights,
  enPassant: number,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  useQuiescence: boolean,
): number {
  const legal = getLegalMovesForState(board, turn, castling, enPassant);
  if (legal.length === 0) {
    if (isInCheck(board, turn)) return -MATE_SCORE + ply;
    return 0; // Stalemate
  }
  if (hasInsufficientMaterial(board)) {
    return 0;
  }
  if (depth <= 0) {
    return useQuiescence
      ? quiescence(board, turn, castling, enPassant, alpha, beta, 4)
      : evaluateBoard(board, turn);
  }

  orderMoves(legal);
  const opp = otherColor(turn);
  let best = -INF;

  for (const m of legal) {
    const { nextCastling, nextEnPassant, undoData } = applyRawMove(board, m, castling);
    const score = -negamax(
      board,
      opp,
      nextCastling,
      nextEnPassant,
      depth - 1,
      ply + 1,
      -beta,
      -alpha,
      useQuiescence,
    );
    revertRawMove(board, m, undoData);

    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

export function chooseBestChessMove(
  state: ChessState,
  difficulty: ChessDifficulty = state.difficulty,
): ChessMove | null {
  const legal = getLegalMoves(state);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0];

  const pieceCount = state.board.filter((p) => p !== null).length;
  const depth =
    difficulty === "casual"
      ? 1
      : difficulty === "club"
        ? 2
        : pieceCount <= 10
          ? 4
          : 3;
  const useQuiescence = difficulty !== "casual";

  const workBoard = cloneBoard(state.board);
  orderMoves(legal);
  const opp = otherColor(state.turn);

  let bestMove = legal[0];
  let bestScore = -INF;
  const candidates: Array<{ move: ChessMove; score: number }> = [];

  for (const m of legal) {
    const { nextCastling, nextEnPassant, undoData } = applyRawMove(
      workBoard,
      m,
      state.castling,
    );
    const key = positionKey(workBoard, opp, nextCastling, nextEnPassant);
    const repCount = state.positionCounts.get(key) ?? 0;

    // For casual mode keep full window so noisy selection among top moves works without cutoff bias
    const searchAlpha = difficulty === "casual" ? -INF : bestScore;
    let score = -negamax(
      workBoard,
      opp,
      nextCastling,
      nextEnPassant,
      depth - 1,
      1,
      -INF,
      -searchAlpha,
      useQuiescence,
    );
    revertRawMove(workBoard, m, undoData);

    if (repCount >= 2 && score > 0) score -= 80;

    if (difficulty === "casual") {
      candidates.push({ move: m, score: score + (Math.random() - 0.5) * 85 });
    } else if (score > bestScore) {
      bestScore = score;
      bestMove = m;
    }
  }

  if (difficulty === "casual") {
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].move;
  }

  return bestMove;
}
