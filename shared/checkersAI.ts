import {
  BOARD_SIZE,
  Board,
  FullMove,
  GameState,
  Player,
  cloneBoard,
  generateFullMoves,
  getCaptureStepsForPiece,
  isDarkSquare,
  opponentOf,
} from './checkersEngine';

export type BotDifficulty = 'beginner' | 'casual' | 'intermediate' | 'advanced' | 'expert';

export interface DifficultyConfig {
  id: BotDifficulty;
  label: string;
  ratingRange: string;
  description: string;
  maxDepth: number;
  quiescenceDepth: number;
  timeLimitMs: number;
  randomnessMargin: number;
  mistakeRate: number;
  useAdvancedEval: boolean;
}

export const BOT_DIFFICULTIES: readonly DifficultyConfig[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    ratingRange: 'Est. 200–500',
    description: 'Shallow lookahead with occasional natural mistakes.',
    maxDepth: 2,
    quiescenceDepth: 0,
    timeLimitMs: 80,
    randomnessMargin: 140,
    mistakeRate: 0.35,
    useAdvancedEval: false,
  },
  {
    id: 'casual',
    label: 'Casual',
    ratingRange: 'Est. 500–800',
    description: 'Basic tactical awareness with limited lookahead.',
    maxDepth: 3,
    quiescenceDepth: 2,
    timeLimitMs: 140,
    randomnessMargin: 65,
    mistakeRate: 0.16,
    useAdvancedEval: false,
  },
  {
    id: 'intermediate',
    label: 'Intermediate',
    ratingRange: 'Est. 800–1200',
    description: 'Solid tactical search and positional structure.',
    maxDepth: 4,
    quiescenceDepth: 4,
    timeLimitMs: 250,
    randomnessMargin: 18,
    mistakeRate: 0.04,
    useAdvancedEval: true,
  },
  {
    id: 'advanced',
    label: 'Advanced',
    ratingRange: 'Est. 1200–1500',
    description: 'Deep alpha-beta search with strong defense and king play.',
    maxDepth: 6,
    quiescenceDepth: 5,
    timeLimitMs: 420,
    randomnessMargin: 0,
    mistakeRate: 0,
    useAdvancedEval: true,
  },
  {
    id: 'expert',
    label: 'Expert',
    ratingRange: 'Est. 1500–1800',
    description: 'Maximum mobile-tuned iterative deepening and endgame mastery.',
    maxDepth: 9,
    quiescenceDepth: 6,
    timeLimitMs: 680,
    randomnessMargin: 0,
    mistakeRate: 0,
    useAdvancedEval: true,
  },
];

export function getDifficultyConfig(id: BotDifficulty): DifficultyConfig {
  return BOT_DIFFICULTIES.find((d) => d.id === id) ?? BOT_DIFFICULTIES[2];
}

const INF = 1_000_000;
const WIN_SCORE = 500_000;

// Center-weighted square bonus for kings and advancing men
const CENTER_BONUS = [
  [0, 1, 0, 1, 0, 1, 0, 1],
  [2, 0, 3, 0, 3, 0, 2, 0],
  [0, 3, 0, 5, 0, 5, 0, 2],
  [3, 0, 6, 0, 7, 0, 4, 0],
  [0, 4, 0, 7, 0, 6, 0, 3],
  [2, 0, 5, 0, 5, 0, 3, 0],
  [0, 2, 0, 3, 0, 3, 0, 2],
  [1, 0, 1, 0, 1, 0, 1, 0],
];

function applyFastMove(board: Board, move: FullMove): Board {
  const next = cloneBoard(board);
  const start = move.path[0];
  const end = move.path[move.path.length - 1];
  const piece = next[start.r][start.c];
  if (!piece) return next;

  next[start.r][start.c] = null;
  for (const cap of move.captured) {
    next[cap.r][cap.c] = null;
  }

  const promoted =
    piece.type === 'man' &&
    ((piece.color === 'black' && end.r === BOARD_SIZE - 1) ||
      (piece.color === 'red' && end.r === 0));

  next[end.r][end.c] = {
    color: piece.color,
    type: promoted ? 'king' : piece.type,
  };
  return next;
}

function hashBoard(board: Board, turn: Player): string {
  let s = turn === 'black' ? 'b' : 'r';
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (!isDarkSquare(r, c)) continue;
      const p = board[r][c];
      if (!p) s += '0';
      else if (p.color === 'black') s += p.type === 'king' ? '2' : '1';
      else s += p.type === 'king' ? '4' : '3';
    }
  }
  return s;
}

function evaluateBoard(board: Board, perspective: Player, advanced: boolean): number {
  let blackScore = 0;
  let redScore = 0;
  let blackCount = 0;
  let redCount = 0;
  let blackKings = 0;
  let redKings = 0;

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (!isDarkSquare(r, c)) continue;
      const p = board[r][c];
      if (!p) continue;

      const isBlack = p.color === 'black';
      if (isBlack) {
        blackCount++;
        if (p.type === 'king') blackKings++;
      } else {
        redCount++;
        if (p.type === 'king') redKings++;
      }

      if (p.type === 'man') {
        // Material + advancement
        const advance = isBlack ? r : 7 - r;
        let val = 100 + advance * (advanced ? 7 : 4);

        if (advanced) {
          // Center control
          val += CENTER_BONUS[r][c] * 2;

          // Back-row bridge guard (protects against opponent promotion)
          if ((isBlack && r === 0) || (!isBlack && r === 7)) {
            val += c === 1 || c === 3 || c === 5 ? 14 : 8;
          }

          // Edge safety (men on side walls cannot be captured)
          if (c === 0 || c === 7) {
            val += 6;
          }

          // Check if piece is immediately exposed to a single jump
          const enemy = opponentOf(p.color);
          const drs = [-1, 1];
          const dcs = [-1, 1];
          let vulnerable = false;
          for (const dr of drs) {
            for (const dc of dcs) {
              const attR = r + dr;
              const attC = c + dc;
              const landR = r - dr;
              const landC = c - dc;
              if (
                attR >= 0 &&
                attR < 8 &&
                attC >= 0 &&
                attC < 8 &&
                landR >= 0 &&
                landR < 8 &&
                landC >= 0 &&
                landC < 8
              ) {
                const attacker = board[attR][attC];
                const landing = board[landR][landC];
                if (attacker && attacker.color === enemy && landing === null) {
                  // Verify attacker can move in direction (-dr, -dc)
                  const canAttackDir =
                    attacker.type === 'king' ||
                    (attacker.color === 'black' ? -dr === 1 : -dr === -1);
                  if (canAttackDir) {
                    vulnerable = true;
                    break;
                  }
                }
              }
            }
            if (vulnerable) break;
          }
          if (vulnerable) {
            val -= 24;
          }
        }

        if (isBlack) blackScore += val;
        else redScore += val;
      } else {
        // King evaluation
        let val = advanced ? 185 : 170;
        if (advanced) {
          val += CENTER_BONUS[r][c] * 5;
          // Penalize trapped corners
          if ((r === 0 && c === 7) || (r === 7 && c === 0)) {
            val -= 14;
          }
          // Bonus for king mobility
          const dirs = [
            [-1, -1],
            [-1, 1],
            [1, -1],
            [1, 1],
          ];
          let freeSquares = 0;
          for (const [dr, dc] of dirs) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr][nc] === null) {
              freeSquares++;
            }
          }
          val += freeSquares * 4;
        }
        if (isBlack) blackScore += val;
        else redScore += val;
      }
    }
  }

  if (blackCount === 0) return perspective === 'red' ? WIN_SCORE : -WIN_SCORE;
  if (redCount === 0) return perspective === 'black' ? WIN_SCORE : -WIN_SCORE;

  // Endgame trade-down bonus: when ahead in material, encourage simplifying pieces
  if (advanced && blackCount + redCount <= 10) {
    const blackTotal = blackCount + blackKings * 0.5;
    const redTotal = redCount + redKings * 0.5;
    if (blackTotal > redTotal + 0.5) {
      blackScore += (12 - redCount) * 8;
    } else if (redTotal > blackTotal + 0.5) {
      redScore += (12 - blackCount) * 8;
    }
  }

  const diff = blackScore - redScore;
  return perspective === 'black' ? diff : -diff;
}

function scoreMoveForOrdering(board: Board, move: FullMove, turn: Player, ttBestKey?: string): number {
  const key = `${move.path[0].r},${move.path[0].c}->${move.path[move.path.length - 1].r},${move.path[move.path.length - 1].c}`;
  if (ttBestKey && key === ttBestKey) return 10_000;

  let score = move.captured.length * 500;
  const start = move.path[0];
  const end = move.path[move.path.length - 1];
  const piece = board[start.r][start.c];
  if (piece?.type === 'man') {
    if ((turn === 'black' && end.r === 7) || (turn === 'red' && end.r === 0)) {
      score += 300;
    }
    score += turn === 'black' ? end.r * 5 : (7 - end.r) * 5;
  }
  score += CENTER_BONUS[end.r][end.c] * 3;
  return score;
}

interface TTEntry {
  depth: number;
  score: number;
  flag: 'EXACT' | 'LOWER' | 'UPPER';
  bestMoveKey: string;
}

interface SearchContext {
  deadline: number;
  nodes: number;
  aborted: boolean;
  config: DifficultyConfig;
  tt: Map<string, TTEntry>;
}

function quiescence(
  board: Board,
  turn: Player,
  alpha: number,
  beta: number,
  qDepth: number,
  ctx: SearchContext,
): number {
  ctx.nodes++;
  if ((ctx.nodes & 511) === 0 && Date.now() >= ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }

  const standPat = evaluateBoard(board, turn, ctx.config.useAdvancedEval);
  if (qDepth <= 0) return standPat;

  // Check if forced captures exist for turn
  let hasCapture = false;
  for (let r = 0; r < BOARD_SIZE && !hasCapture; r++) {
    for (let c = 0; c < BOARD_SIZE && !hasCapture; c++) {
      const p = board[r][c];
      if (p && p.color === turn && getCaptureStepsForPiece(board, { r, c }).length > 0) {
        hasCapture = true;
      }
    }
  }

  if (!hasCapture) {
    return standPat;
  }

  const moves = generateFullMoves(board, turn);
  if (moves.length === 0) return -WIN_SCORE;

  let best = -INF;
  for (const move of moves) {
    const nextBoard = applyFastMove(board, move);
    const score = -quiescence(nextBoard, opponentOf(turn), -beta, -alpha, qDepth - 1, ctx);
    if (ctx.aborted) return 0;
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

function negamax(
  board: Board,
  turn: Player,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  ctx: SearchContext,
): number {
  ctx.nodes++;
  if ((ctx.nodes & 511) === 0 && Date.now() >= ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }

  const key = hashBoard(board, turn);
  const ttEntry = ctx.tt.get(key);
  if (ttEntry && ttEntry.depth >= depth) {
    if (ttEntry.flag === 'EXACT') return ttEntry.score;
    if (ttEntry.flag === 'LOWER' && ttEntry.score > alpha) alpha = ttEntry.score;
    else if (ttEntry.flag === 'UPPER' && ttEntry.score < beta) beta = ttEntry.score;
    if (alpha >= beta) return ttEntry.score;
  }

  const moves = generateFullMoves(board, turn);
  if (moves.length === 0) {
    return -WIN_SCORE + ply * 50; // Prefer winning sooner / losing slower
  }

  // Single forced move extension (don't burn depth on forced single captures)
  const effectiveDepth = moves.length === 1 && depth <= 2 ? depth + 1 : depth;

  if (effectiveDepth <= 0) {
    if (ctx.config.quiescenceDepth > 0) {
      return quiescence(board, turn, alpha, beta, ctx.config.quiescenceDepth, ctx);
    }
    return evaluateBoard(board, turn, ctx.config.useAdvancedEval);
  }

  moves.sort(
    (a, b) =>
      scoreMoveForOrdering(board, b, turn, ttEntry?.bestMoveKey) -
      scoreMoveForOrdering(board, a, turn, ttEntry?.bestMoveKey),
  );

  const origAlpha = alpha;
  let bestScore = -INF;
  let bestKey = '';

  for (const move of moves) {
    const nextBoard = applyFastMove(board, move);
    const score = -negamax(
      nextBoard,
      opponentOf(turn),
      effectiveDepth - 1,
      ply + 1,
      -beta,
      -alpha,
      ctx,
    );
    if (ctx.aborted) return 0;

    if (score > bestScore) {
      bestScore = score;
      bestKey = `${move.path[0].r},${move.path[0].c}->${move.path[move.path.length - 1].r},${move.path[move.path.length - 1].c}`;
    }
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }

  if (ctx.tt.size < 40_000) {
    ctx.tt.set(key, {
      depth,
      score: bestScore,
      flag: bestScore <= origAlpha ? 'UPPER' : bestScore >= beta ? 'LOWER' : 'EXACT',
      bestMoveKey: bestKey,
    });
  }

  return bestScore;
}

export function chooseBotMove(state: GameState, difficulty: BotDifficulty): FullMove | null {
  if (state.status !== 'playing') return null;

  const moves = generateFullMoves(state.board, state.turn);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  const config = getDifficultyConfig(difficulty);
  const startTime = Date.now();
  const deadline = startTime + config.timeLimitMs;

  const ctx: SearchContext = {
    deadline,
    nodes: 0,
    aborted: false,
    config,
    tt: new Map(),
  };

  let scoredMoves: { move: FullMove; score: number }[] = moves.map((m) => ({
    move: m,
    score: scoreMoveForOrdering(state.board, m, state.turn),
  }));

  // Iterative deepening loop
  for (let depth = 1; depth <= config.maxDepth; depth++) {
    ctx.aborted = false;
    const currentResults: { move: FullMove; score: number }[] = [];

    // Order root moves by previous iteration's scores
    scoredMoves.sort((a, b) => b.score - a.score);

    let alpha = -INF;
    const beta = INF;

    for (const item of scoredMoves) {
      const nextBoard = applyFastMove(state.board, item.move);
      const score = -negamax(
        nextBoard,
        opponentOf(state.turn),
        depth - 1,
        1,
        -beta,
        -alpha,
        ctx,
      );
      if (ctx.aborted) break;
      currentResults.push({ move: item.move, score });
      if (score > alpha) alpha = score;
    }

    if (!ctx.aborted && currentResults.length === scoredMoves.length) {
      scoredMoves = currentResults;
      // Stop early if forced win found
      if (scoredMoves[0].score >= WIN_SCORE - 1000) break;
    } else {
      break;
    }

    if (Date.now() >= deadline) break;
  }

  scoredMoves.sort((a, b) => b.score - a.score);

  // Apply controlled randomness / plausible imperfections for Beginner & Casual
  if (config.mistakeRate > 0 && scoredMoves.length > 1 && Math.random() < config.mistakeRate) {
    const bestScore = scoredMoves[0].score;
    const candidates = scoredMoves.filter(
      (item, idx) => idx < 4 && bestScore - item.score <= config.randomnessMargin,
    );
    if (candidates.length > 1) {
      // Pick one of the non-top plausible moves (or random among candidates)
      const pickIdx = Math.floor(Math.random() * candidates.length);
      return candidates[pickIdx].move;
    }
  }

  // Slight tie-breaking variety among equal top moves
  const topScore = scoredMoves[0].score;
  const tied = scoredMoves.filter((m) => Math.abs(m.score - topScore) <= 4);
  return tied[Math.floor(Math.random() * tied.length)].move;
}
