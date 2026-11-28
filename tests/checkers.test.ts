import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOARD_SIZE,
  GameState,
  NO_PROGRESS_DRAW_PLIES,
  applyFullMove,
  applyStepMove,
  countPieces,
  createInitialGameState,
  generateFullMoves,
  getLegalSteps,
  isDarkSquare,
} from '../shared/checkersEngine';
import { BOT_DIFFICULTIES, chooseBotMove } from '../shared/checkersAI';

function emptyState(turn: 'black' | 'red' = 'black'): GameState {
  return {
    board: Array.from({ length: BOARD_SIZE }, () =>
      Array.from({ length: BOARD_SIZE }, () => null),
    ),
    turn,
    pendingCapture: null,
    status: 'playing',
    winner: null,
    endReason: null,
    noProgressCount: 0,
    positionCounts: {},
    moveNumber: 1,
    lastMove: null,
  };
}

test('initial board setup has 12 black and 12 red pieces on dark squares', () => {
  const state = createInitialGameState();
  const counts = countPieces(state.board);
  assert.equal(counts.black, 12);
  assert.equal(counts.red, 12);
  assert.equal(counts.blackKings, 0);
  assert.equal(counts.redKings, 0);
  assert.equal(state.turn, 'black');

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (!isDarkSquare(r, c)) {
        assert.equal(state.board[r][c], null);
      }
    }
  }
  assert.equal(getLegalSteps(state).length, 7);
});

test('prevents illegal moves, backward man moves, and out-of-turn moves', () => {
  const state = createInitialGameState();
  // Red trying to move on black's turn
  const outOfTurn = applyStepMove(state, { r: 5, c: 0 }, { r: 4, c: 1 });
  assert.equal(outOfTurn.ok, false);

  // Black trying to move onto a light square
  const lightSq = applyStepMove(state, { r: 2, c: 1 }, { r: 3, c: 1 });
  assert.equal(lightSq.ok, false);

  // Man trying to move backward
  const s = emptyState('black');
  s.board[3][2] = { color: 'black', type: 'man' };
  s.board[5][4] = { color: 'red', type: 'man' };
  const backwardMan = applyStepMove(s, { r: 3, c: 2 }, { r: 2, c: 1 });
  assert.equal(backwardMan.ok, false);
});

test('enforces mandatory captures over simple moves', () => {
  const s = emptyState('black');
  s.board[2][1] = { color: 'black', type: 'man' };
  s.board[3][2] = { color: 'red', type: 'man' };
  s.board[2][5] = { color: 'black', type: 'man' };

  const legal = getLegalSteps(s);
  assert.equal(legal.length, 1);
  assert.deepEqual(legal[0].from, { r: 2, c: 1 });
  assert.deepEqual(legal[0].to, { r: 4, c: 3 });

  // Trying to move the non-capturing piece must fail
  const illegalSimple = applyStepMove(s, { r: 2, c: 5 }, { r: 3, c: 6 });
  assert.equal(illegalSimple.ok, false);
});

test('multi-jump keeps same piece active, removes captured pieces only after sequence ends', () => {
  const s = emptyState('black');
  s.board[1][2] = { color: 'black', type: 'man' };
  s.board[2][3] = { color: 'red', type: 'man' };
  s.board[4][5] = { color: 'red', type: 'man' };
  s.board[6][7] = { color: 'red', type: 'man' }; // keeps red alive after 2 captures

  // First jump: (1,2) -> (3,4) over (2,3)
  const hop1 = applyStepMove(s, { r: 1, c: 2 }, { r: 3, c: 4 });
  assert.equal(hop1.ok, true);
  if (!hop1.ok) return;

  assert.equal(hop1.turnEnded, false);
  assert.equal(hop1.state.turn, 'black');
  assert.ok(hop1.state.pendingCapture);
  assert.deepEqual(hop1.state.pendingCapture.piecePos, { r: 3, c: 4 });
  // Captured piece (2,3) is still on the board until the complete capture sequence ends
  assert.ok(hop1.state.board[2][3] !== null);

  // Second jump: (3,4) -> (5,6) over (4,5)
  const hop2 = applyStepMove(hop1.state, { r: 3, c: 4 }, { r: 5, c: 6 });
  assert.equal(hop2.ok, true);
  if (!hop2.ok) return;

  assert.equal(hop2.turnEnded, true);
  assert.equal(hop2.state.turn, 'red');
  assert.equal(hop2.state.pendingCapture, null);
  // Both captured pieces removed immediately after complete capture sequence
  assert.equal(hop2.state.board[2][3], null);
  assert.equal(hop2.state.board[4][5], null);
});

test('king promotion via capture ends turn immediately without continuing backward', () => {
  const s = emptyState('black');
  s.board[5][2] = { color: 'black', type: 'man' };
  s.board[6][3] = { color: 'red', type: 'man' };
  s.board[6][5] = { color: 'red', type: 'man' }; // would be jumpable backward if turn didn't end

  const res = applyStepMove(s, { r: 5, c: 2 }, { r: 7, c: 4 });
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.promoted, true);
  assert.equal(res.turnEnded, true);
  assert.equal(res.state.turn, 'red');
  assert.equal(res.state.board[7][4]?.type, 'king');
  assert.equal(res.state.board[6][3], null);
  assert.ok(res.state.board[6][5] !== null);
});

test('kings move and capture backward by one square/jump only (not flying kings)', () => {
  const s = emptyState('red');
  s.board[3][4] = { color: 'red', type: 'king' };
  s.board[0][1] = { color: 'black', type: 'man' };

  const legal = getLegalSteps(s);
  assert.equal(legal.length, 4);
  // Cannot fly 2+ empty squares
  const flyingAttempt = applyStepMove(s, { r: 3, c: 4 }, { r: 5, c: 2 });
  assert.equal(flyingAttempt.ok, false);

  // Backward capture by king
  s.board[4][3] = { color: 'black', type: 'man' };
  const capRes = applyStepMove(s, { r: 3, c: 4 }, { r: 5, c: 2 });
  assert.equal(capRes.ok, true);
  if (!capRes.ok) return;
  assert.equal(capRes.state.board[4][3], null);
  assert.equal(capRes.state.board[5][2]?.type, 'king');
});

test('detects win by no remaining pieces and win by no legal moves', () => {
  const s1 = emptyState('black');
  s1.board[2][1] = { color: 'black', type: 'man' };
  s1.board[3][2] = { color: 'red', type: 'man' };
  const winCap = applyStepMove(s1, { r: 2, c: 1 }, { r: 4, c: 3 });
  assert.equal(winCap.ok, true);
  if (winCap.ok) {
    assert.equal(winCap.state.status, 'ended');
    assert.equal(winCap.state.winner, 'black');
    assert.equal(winCap.state.endReason, 'no_pieces');
  }

  // No legal moves: Red man trapped at (0,1) — wait, red man at row 0 is already at top, cannot move forward
  // Place red man at (1,0) blocked at (0,1) by black piece and nothing to capture
  const s2 = emptyState('black');
  s2.board[0][3] = { color: 'black', type: 'man' };
  s2.board[1][0] = { color: 'red', type: 'man' };
  // Move black to (0,1)? Black moves downward! So put black king at (1,2) moving to (0,1)
  s2.board[0][3] = null;
  s2.board[1][2] = { color: 'black', type: 'king' };
  const winBlock = applyStepMove(s2, { r: 1, c: 2 }, { r: 0, c: 1 });
  assert.equal(winBlock.ok, true);
  if (winBlock.ok) {
    assert.equal(winBlock.state.status, 'ended');
    assert.equal(winBlock.state.winner, 'black');
    assert.equal(winBlock.state.endReason, 'no_moves');
  }
});

test('detects draws via threefold repetition and 40-move no-progress rule', () => {
  // 40-move no-progress rule
  const s = emptyState('black');
  s.board[2][1] = { color: 'black', type: 'king' };
  s.board[5][6] = { color: 'red', type: 'king' };
  s.noProgressCount = NO_PROGRESS_DRAW_PLIES - 1;
  const draw40 = applyStepMove(s, { r: 2, c: 1 }, { r: 3, c: 2 });
  assert.equal(draw40.ok, true);
  if (draw40.ok) {
    assert.equal(draw40.state.status, 'ended');
    assert.equal(draw40.state.winner, 'draw');
    assert.equal(draw40.state.endReason, 'forty_move_rule');
  }

  // Threefold repetition
  let repState = emptyState('black');
  repState.board[2][1] = { color: 'black', type: 'king' };
  repState.board[5][6] = { color: 'red', type: 'king' };
  // Ping-pong both kings back and forth until repetition triggers
  const cycle = [
    [{ r: 2, c: 1 }, { r: 3, c: 2 }],
    [{ r: 5, c: 6 }, { r: 4, c: 5 }],
    [{ r: 3, c: 2 }, { r: 2, c: 1 }],
    [{ r: 4, c: 5 }, { r: 5, c: 6 }],
  ] as const;

  for (let round = 0; round < 3 && repState.status === 'playing'; round++) {
    for (const [from, to] of cycle) {
      const r = applyStepMove(repState, from, to);
      assert.equal(r.ok, true);
      if (r.ok) repState = r.state;
      if (repState.status === 'ended') break;
    }
  }
  assert.equal(repState.status, 'ended');
  assert.equal(repState.winner, 'draw');
  assert.equal(repState.endReason, 'threefold_repetition');
});

test('all five bot difficulty levels return legal moves within performance budget and obey mandatory captures', () => {
  const initial = createInitialGameState();
  for (const level of BOT_DIFFICULTIES) {
    const start = Date.now();
    const move = chooseBotMove(initial, level.id);
    const elapsed = Date.now() - start;
    assert.ok(move, `${level.id} should return a move`);
    assert.ok(elapsed < 1000, `${level.id} took ${elapsed}ms, expected < 1000ms`);
    const applied = applyFullMove(initial, move);
    assert.equal(applied.ok, true, `${level.id} move must be legal`);
  }

  // Verify bot never skips mandatory capture even at beginner
  const forced = emptyState('black');
  forced.board[2][1] = { color: 'black', type: 'man' };
  forced.board[3][2] = { color: 'red', type: 'man' };
  forced.board[2][5] = { color: 'black', type: 'man' };
  const legalMoves = generateFullMoves(forced.board, 'black');
  assert.equal(legalMoves.length, 1);

  for (const level of BOT_DIFFICULTIES) {
    const move = chooseBotMove(forced, level.id);
    assert.ok(move);
    assert.equal(move.captured.length, 1);
  }
});
