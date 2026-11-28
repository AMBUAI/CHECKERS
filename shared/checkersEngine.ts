export type Player = 'black' | 'red';
export type PieceType = 'man' | 'king';

export interface Piece {
  color: Player;
  type: PieceType;
}

export type Board = (Piece | null)[][];

export interface Position {
  r: number;
  c: number;
}

export interface PendingCapture {
  piecePos: Position;
  capturedPositions: Position[];
}

export type EndReason =
  | 'no_pieces'
  | 'no_moves'
  | 'threefold_repetition'
  | 'forty_move_rule'
  | 'abandonment'
  | 'resignation'
  | 'draw_agreed';

export interface LastMoveInfo {
  from: Position;
  to: Position;
  captured: Position[];
}

export interface GameState {
  board: Board;
  turn: Player;
  pendingCapture: PendingCapture | null;
  status: 'playing' | 'ended';
  winner: Player | 'draw' | null;
  endReason: EndReason | null;
  noProgressCount: number;
  positionCounts: Record<string, number>;
  moveNumber: number;
  lastMove: LastMoveInfo | null;
}

export interface LegalStep {
  from: Position;
  to: Position;
  captured: Position | null;
}

export interface FullMove {
  path: Position[];
  captured: Position[];
}

export type MoveResult =
  | { ok: true; state: GameState; promoted: boolean; turnEnded: boolean }
  | { ok: false; error: string };

export const BOARD_SIZE = 8;
export const NO_PROGRESS_DRAW_PLIES = 80; // 40 full moves without capture or man advance
export const REPETITION_DRAW_COUNT = 3;

export function opponentOf(player: Player): Player {
  return player === 'black' ? 'red' : 'black';
}

export function isDarkSquare(r: number, c: number): boolean {
  return (r + c) % 2 === 1;
}

export function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

export function samePos(a: Position, b: Position): boolean {
  return a.r === b.r && a.c === b.c;
}

export function cloneBoard(board: Board): Board {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function createInitialBoard(): Board {
  const board: Board = Array.from({ length: BOARD_SIZE }, () =>
    Array.from({ length: BOARD_SIZE }, () => null),
  );

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (!isDarkSquare(r, c)) continue;
      if (r < 3) {
        board[r][c] = { color: 'black', type: 'man' };
      } else if (r >= 5) {
        board[r][c] = { color: 'red', type: 'man' };
      }
    }
  }
  return board;
}

export function serializePosition(board: Board, turn: Player): string {
  let out = turn === 'black' ? 'b:' : 'r:';
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (!isDarkSquare(r, c)) continue;
      const p = board[r][c];
      if (!p) {
        out += '.';
      } else if (p.color === 'black') {
        out += p.type === 'king' ? 'B' : 'b';
      } else {
        out += p.type === 'king' ? 'R' : 'r';
      }
    }
  }
  return out;
}

export function createInitialGameState(): GameState {
  const board = createInitialBoard();
  const turn: Player = 'black';
  const posKey = serializePosition(board, turn);
  return {
    board,
    turn,
    pendingCapture: null,
    status: 'playing',
    winner: null,
    endReason: null,
    noProgressCount: 0,
    positionCounts: { [posKey]: 1 },
    moveNumber: 1,
    lastMove: null,
  };
}

export function countPieces(board: Board): {
  black: number;
  red: number;
  blackKings: number;
  redKings: number;
} {
  let black = 0;
  let red = 0;
  let blackKings = 0;
  let redKings = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p) continue;
      if (p.color === 'black') {
        black++;
        if (p.type === 'king') blackKings++;
      } else {
        red++;
        if (p.type === 'king') redKings++;
      }
    }
  }
  return { black, red, blackKings, redKings };
}

function getMoveDirections(piece: Piece): ReadonlyArray<readonly [number, number]> {
  if (piece.type === 'king') {
    return [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ];
  }
  return piece.color === 'black'
    ? [
        [1, -1],
        [1, 1],
      ]
    : [
        [-1, -1],
        [-1, 1],
      ];
}

function isPromotionRow(color: Player, r: number): boolean {
  return color === 'black' ? r === BOARD_SIZE - 1 : r === 0;
}

export function getCaptureStepsForPiece(
  board: Board,
  pos: Position,
  excludedCaptured: Position[] = [],
): LegalStep[] {
  const piece = board[pos.r]?.[pos.c];
  if (!piece) return [];

  const steps: LegalStep[] = [];
  const enemy = opponentOf(piece.color);
  const dirs = getMoveDirections(piece);

  for (const [dr, dc] of dirs) {
    const midR = pos.r + dr;
    const midC = pos.c + dc;
    const landR = pos.r + dr * 2;
    const landC = pos.c + dc * 2;

    if (!inBounds(landR, landC)) continue;
    const midPiece = board[midR][midC];
    if (!midPiece || midPiece.color !== enemy) continue;
    if (excludedCaptured.some((ex) => ex.r === midR && ex.c === midC)) continue;
    if (board[landR][landC] !== null) continue;

    steps.push({
      from: { r: pos.r, c: pos.c },
      to: { r: landR, c: landC },
      captured: { r: midR, c: midC },
    });
  }
  return steps;
}

function getSimpleStepsForPiece(board: Board, pos: Position): LegalStep[] {
  const piece = board[pos.r]?.[pos.c];
  if (!piece) return [];

  const steps: LegalStep[] = [];
  const dirs = getMoveDirections(piece);
  for (const [dr, dc] of dirs) {
    const nr = pos.r + dr;
    const nc = pos.c + dc;
    if (!inBounds(nr, nc)) continue;
    if (board[nr][nc] !== null) continue;
    steps.push({
      from: { r: pos.r, c: pos.c },
      to: { r: nr, c: nc },
      captured: null,
    });
  }
  return steps;
}

export function getLegalSteps(state: GameState): LegalStep[] {
  if (state.status !== 'playing') return [];

  if (state.pendingCapture) {
    return getCaptureStepsForPiece(
      state.board,
      state.pendingCapture.piecePos,
      state.pendingCapture.capturedPositions,
    );
  }

  const captures: LegalStep[] = [];
  const simples: LegalStep[] = [];

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = state.board[r][c];
      if (!p || p.color !== state.turn) continue;
      const pos = { r, c };
      const pieceCaps = getCaptureStepsForPiece(state.board, pos);
      if (pieceCaps.length > 0) {
        captures.push(...pieceCaps);
      } else if (captures.length === 0) {
        simples.push(...getSimpleStepsForPiece(state.board, pos));
      }
    }
  }

  return captures.length > 0 ? captures : simples;
}

export function hasMandatoryCapture(state: GameState): boolean {
  const steps = getLegalSteps(state);
  return steps.length > 0 && steps[0].captured !== null;
}

function finalizeTurn(
  board: Board,
  currentTurn: Player,
  wasManAdvanceOrCapture: boolean,
  prevNoProgress: number,
  prevPositionCounts: Record<string, number>,
  prevMoveNumber: number,
  lastMove: LastMoveInfo,
): GameState {
  const nextTurn = opponentOf(currentTurn);
  const counts = countPieces(board);
  const opponentRemaining = nextTurn === 'black' ? counts.black : counts.red;
  const nextNoProgress = wasManAdvanceOrCapture ? 0 : prevNoProgress + 1;

  if (opponentRemaining === 0) {
    return {
      board,
      turn: nextTurn,
      pendingCapture: null,
      status: 'ended',
      winner: currentTurn,
      endReason: 'no_pieces',
      noProgressCount: nextNoProgress,
      positionCounts: { ...prevPositionCounts },
      moveNumber: prevMoveNumber + 1,
      lastMove,
    };
  }

  const posKey = serializePosition(board, nextTurn);
  const nextCounts = { ...prevPositionCounts };
  nextCounts[posKey] = (nextCounts[posKey] ?? 0) + 1;

  const tentativeState: GameState = {
    board,
    turn: nextTurn,
    pendingCapture: null,
    status: 'playing',
    winner: null,
    endReason: null,
    noProgressCount: nextNoProgress,
    positionCounts: nextCounts,
    moveNumber: prevMoveNumber + 1,
    lastMove,
  };

  const nextLegal = getLegalSteps(tentativeState);
  if (nextLegal.length === 0) {
    return {
      ...tentativeState,
      status: 'ended',
      winner: currentTurn,
      endReason: 'no_moves',
    };
  }

  if (nextCounts[posKey] >= REPETITION_DRAW_COUNT) {
    return {
      ...tentativeState,
      status: 'ended',
      winner: 'draw',
      endReason: 'threefold_repetition',
    };
  }

  if (nextNoProgress >= NO_PROGRESS_DRAW_PLIES) {
    return {
      ...tentativeState,
      status: 'ended',
      winner: 'draw',
      endReason: 'forty_move_rule',
    };
  }

  return tentativeState;
}

export function applyStepMove(state: GameState, from: Position, to: Position): MoveResult {
  if (state.status !== 'playing') {
    return { ok: false, error: 'Match has already ended.' };
  }
  if (!inBounds(from.r, from.c) || !inBounds(to.r, to.c)) {
    return { ok: false, error: 'Move coordinates are out of bounds.' };
  }
  if (!isDarkSquare(from.r, from.c) || !isDarkSquare(to.r, to.c)) {
    return { ok: false, error: 'Pieces may only occupy dark squares.' };
  }

  const legal = getLegalSteps(state);
  const matched = legal.find((s) => samePos(s.from, from) && samePos(s.to, to));
  if (!matched) {
    if (legal.length > 0 && legal[0].captured !== null) {
      return {
        ok: false,
        error: state.pendingCapture
          ? 'You must continue capturing with the active piece.'
          : 'A capture is mandatory.',
      };
    }
    return { ok: false, error: 'Illegal move.' };
  }

  const nextBoard = cloneBoard(state.board);
  const movingPiece = nextBoard[from.r][from.c];
  if (!movingPiece) {
    return { ok: false, error: 'No piece on starting square.' };
  }

  const wasMan = movingPiece.type === 'man';
  nextBoard[from.r][from.c] = null;
  nextBoard[to.r][to.c] = movingPiece;

  const shouldPromote = wasMan && isPromotionRow(movingPiece.color, to.r);
  if (shouldPromote) {
    movingPiece.type = 'king';
  }

  if (matched.captured === null) {
    const finalized = finalizeTurn(
      nextBoard,
      state.turn,
      wasMan,
      state.noProgressCount,
      state.positionCounts,
      state.moveNumber,
      { from: { ...from }, to: { ...to }, captured: [] },
    );
    return { ok: true, state: finalized, promoted: shouldPromote, turnEnded: true };
  }

  // Capture move: keep captured pieces in pendingCapture until complete sequence finishes.
  const capturedSoFar = [
    ...(state.pendingCapture ? state.pendingCapture.capturedPositions : []),
    matched.captured,
  ];

  // English/American Checkers rule: reaching the back row as a man ends the capture turn immediately upon promotion.
  const furtherCaptures = shouldPromote
    ? []
    : getCaptureStepsForPiece(nextBoard, to, capturedSoFar);

  if (furtherCaptures.length > 0) {
    return {
      ok: true,
      promoted: false,
      turnEnded: false,
      state: {
        ...state,
        board: nextBoard,
        pendingCapture: {
          piecePos: { ...to },
          capturedPositions: capturedSoFar,
        },
        lastMove: {
          from: { ...from },
          to: { ...to },
          captured: capturedSoFar.map((p) => ({ ...p })),
        },
      },
    };
  }

  // Capture sequence complete: remove all captured pieces immediately.
  for (const cap of capturedSoFar) {
    nextBoard[cap.r][cap.c] = null;
  }

  const finalized = finalizeTurn(
    nextBoard,
    state.turn,
    true,
    state.noProgressCount,
    state.positionCounts,
    state.moveNumber,
    {
      from: state.lastMove && state.pendingCapture ? { ...state.lastMove.from } : { ...from },
      to: { ...to },
      captured: capturedSoFar.map((p) => ({ ...p })),
    },
  );
  return { ok: true, state: finalized, promoted: shouldPromote, turnEnded: true };
}

/**
 * Generates all complete turn moves (resolving multi-jumps into single FullMove paths)
 * for use by the AI search engine. Strictly enforces all American Checkers rules.
 */
export function generateFullMoves(board: Board, turn: Player): FullMove[] {
  const captureMoves: FullMove[] = [];

  function exploreCaptures(
    b: Board,
    pos: Position,
    path: Position[],
    captured: Position[],
    piece: Piece,
  ): void {
    const nextHops = getCaptureStepsForPiece(b, pos, captured);
    if (nextHops.length === 0) {
      if (captured.length > 0) {
        captureMoves.push({ path, captured });
      }
      return;
    }

    for (const hop of nextHops) {
      const cap = hop.captured!;
      const nextBoard = cloneBoard(b);
      const moved = { ...piece };
      nextBoard[pos.r][pos.c] = null;
      nextBoard[hop.to.r][hop.to.c] = moved;

      const promoted = moved.type === 'man' && isPromotionRow(moved.color, hop.to.r);
      if (promoted) {
        moved.type = 'king';
      }

      const nextPath = [...path, hop.to];
      const nextCaptured = [...captured, cap];

      if (promoted) {
        // Promotion ends the capture sequence immediately in American Checkers.
        captureMoves.push({ path: nextPath, captured: nextCaptured });
      } else {
        exploreCaptures(nextBoard, hop.to, nextPath, nextCaptured, moved);
      }
    }
  }

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const piece = board[r][c];
      if (!piece || piece.color !== turn) continue;
      exploreCaptures(board, { r, c }, [{ r, c }], [], piece);
    }
  }

  if (captureMoves.length > 0) {
    return captureMoves;
  }

  const simpleMoves: FullMove[] = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const piece = board[r][c];
      if (!piece || piece.color !== turn) continue;
      const steps = getSimpleStepsForPiece(board, { r, c });
      for (const s of steps) {
        simpleMoves.push({ path: [s.from, s.to], captured: [] });
      }
    }
  }
  return simpleMoves;
}

export function applyFullMove(state: GameState, move: FullMove): MoveResult {
  let current = state;
  let promotedAny = false;
  for (let i = 0; i < move.path.length - 1; i++) {
    const res = applyStepMove(current, move.path[i], move.path[i + 1]);
    if (!res.ok) return res;
    current = res.state;
    if (res.promoted) promotedAny = true;
  }
  return { ok: true, state: current, promoted: promotedAny, turnEnded: true };
}
