import React, { useRef } from 'react';
import { motion } from 'motion/react';
import { Crown } from 'lucide-react';
import {
  BOARD_SIZE,
  Board,
  GameState,
  LegalStep,
  Player,
  Position,
  isDarkSquare,
  samePos,
} from '../../shared/checkersEngine';

interface CheckersBoardProps {
  gameState: GameState;
  perspective: Player;
  selectedPos: Position | null;
  legalSteps: LegalStep[];
  interactive: boolean;
  onSquareTap: (pos: Position) => void;
}

interface DetectedSlide {
  from: Position;
  to: Position;
  isJump: boolean;
  animId: number;
}

function detectBoardTransition(prev: Board, next: Board): { from: Position; to: Position } | null {
  let to: Position | null = null;
  let movedColor: Player | null = null;

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (prev[r][c] === null && next[r][c] !== null) {
        if (to !== null) return null; // Board reset / new game (multiple pieces appeared)
        to = { r, c };
        movedColor = next[r][c]!.color;
      }
    }
  }

  if (!to || !movedColor) return null;

  let from: Position | null = null;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (prev[r][c] !== null && prev[r][c]!.color === movedColor && next[r][c] === null) {
        if (from !== null) return null; // Board reset
        from = { r, c };
      }
    }
  }

  if (!from) return null;
  return { from, to };
}

const FILES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export const CheckersBoard: React.FC<CheckersBoardProps> = ({
  gameState,
  perspective,
  selectedPos,
  legalSteps,
  interactive,
  onSquareTap,
}) => {
  const flipped = perspective === 'black';
  const hasCapture = legalSteps.length > 0 && legalSteps[0].captured !== null;

  const prevBoardRef = useRef<Board>(gameState.board);
  const animCounterRef = useRef(0);
  const lastSlideRef = useRef<DetectedSlide | null>(null);

  if (prevBoardRef.current !== gameState.board) {
    const detected = detectBoardTransition(prevBoardRef.current, gameState.board);
    prevBoardRef.current = gameState.board;
    if (detected) {
      animCounterRef.current += 1;
      lastSlideRef.current = {
        from: detected.from,
        to: detected.to,
        isJump: Math.abs(detected.from.r - detected.to.r) === 2,
        animId: animCounterRef.current,
      };
    } else {
      lastSlideRef.current = null;
    }
  }

  const activeSlide = lastSlideRef.current;

  const activeDestinations = selectedPos
    ? legalSteps.filter((step) => samePos(step.from, selectedPos))
    : [];

  const movableOrigins = new Set(legalSteps.map((s) => `${s.from.r},${s.from.c}`));
  const pendingCapturedSet = new Set(
    (gameState.pendingCapture?.capturedPositions ?? []).map((p) => `${p.r},${p.c}`),
  );

  const selectedPiece = selectedPos ? gameState.board[selectedPos.r]?.[selectedPos.c] : null;

  const squares: React.ReactNode[] = [];

  for (let vr = 0; vr < BOARD_SIZE; vr++) {
    for (let vc = 0; vc < BOARD_SIZE; vc++) {
      const r = flipped ? BOARD_SIZE - 1 - vr : vr;
      const c = flipped ? BOARD_SIZE - 1 - vc : vc;
      const dark = isDarkSquare(r, c);
      const pos: Position = { r, c };
      const key = `${r},${c}`;
      const piece = gameState.board[r][c];

      const isSelected = selectedPos !== null && samePos(selectedPos, pos);
      const destStep = activeDestinations.find((s) => samePos(s.to, pos));
      const isDestination = Boolean(destStep);
      const willCrownHere =
        isDestination &&
        selectedPiece?.type === 'man' &&
        ((selectedPiece.color === 'black' && r === BOARD_SIZE - 1) ||
          (selectedPiece.color === 'red' && r === 0));

      const isMandatoryPiece =
        interactive && hasCapture && piece !== null && movableOrigins.has(key) && !isSelected;
      const isPendingCaptured = pendingCapturedSet.has(key);

      const isLastMoveSquare =
        gameState.lastMove !== null &&
        (samePos(gameState.lastMove.from, pos) || samePos(gameState.lastMove.to, pos));

      const canTapSquare =
        interactive &&
        dark &&
        (isDestination || (piece !== null && piece.color === gameState.turn && movableOrigins.has(key)));

      const isJustMovedHere = activeSlide !== null && samePos(activeSlide.to, pos);
      let dxPct = 0;
      let dyPct = 0;
      if (isJustMovedHere && activeSlide) {
        const fromVr = flipped ? BOARD_SIZE - 1 - activeSlide.from.r : activeSlide.from.r;
        const fromVc = flipped ? BOARD_SIZE - 1 - activeSlide.from.c : activeSlide.from.c;
        dxPct = (fromVc - vc) * 100;
        dyPct = (fromVr - vr) * 100;
      }

      squares.push(
        <button
          key={key}
          type="button"
          onClick={() => onSquareTap(pos)}
          disabled={!dark}
          aria-label={`Square ${FILES[c]}${BOARD_SIZE - r}${piece ? ` ${piece.color} ${piece.type}` : ''}`}
          style={{
            background: dark
              ? isLastMoveSquare
                ? 'linear-gradient(155deg, #272019 0%, #1C1611 100%)'
                : 'linear-gradient(155deg, #191512 0%, #120F0D 100%)'
              : 'linear-gradient(155deg, #4B3D2F 0%, #3C3024 100%)',
          }}
          className={`relative aspect-square w-full flex items-center justify-center p-1 transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5B869] ${
            dark ? 'shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]' : 'shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
          } ${canTapSquare ? 'cursor-pointer active:brightness-115' : 'cursor-default'}`}
        >
          {/* Subtle coordinate markers along outer left & bottom edges */}
          {vc === 0 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0.5 left-1 font-mono-tabular text-[9px] font-semibold text-[#8A7D6F]/65 leading-none"
            >
              {BOARD_SIZE - r}
            </span>
          )}
          {vr === BOARD_SIZE - 1 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0.5 right-1 font-mono-tabular text-[9px] font-semibold text-[#8A7D6F]/65 leading-none"
            >
              {FILES[c]}
            </span>
          )}

          {/* Last move subtle brass rim */}
          {dark && isLastMoveSquare && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-[#E5B869]/30"
            />
          )}

          {/* Legal destination indicator */}
          {isDestination && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
              {destStep?.captured ? (
                <span className="flex h-[70%] w-[70%] items-center justify-center rounded-full border-2 border-[#E5B869] bg-[#E5B869]/18 shadow-[0_0_14px_rgba(229,184,105,0.32)]">
                  {willCrownHere && <Crown className="h-3.5 w-3.5 text-[#E5B869]" />}
                </span>
              ) : willCrownHere ? (
                <span className="flex h-[56%] w-[56%] items-center justify-center rounded-full border border-[#E5B869]/80 bg-[#E5B869]/18">
                  <Crown className="h-3.5 w-3.5 text-[#E5B869]" />
                </span>
              ) : (
                <span className="h-[30%] w-[30%] rounded-full bg-emerald-400/90 shadow-[0_0_10px_rgba(52,211,153,0.55)]" />
              )}
            </span>
          )}

          {/* Sculpted 3D-rimmed tournament checker piece */}
          {piece && (
            <motion.div
              key={isJustMovedHere && activeSlide ? `move-${activeSlide.animId}` : `static-${key}-${piece.color}`}
              initial={
                isJustMovedHere && activeSlide
                  ? {
                      x: `${dxPct}%`,
                      y: `${dyPct}%`,
                      scale: activeSlide.isJump ? 1.14 : 1.04,
                    }
                  : false
              }
              animate={{
                x: 0,
                y: 0,
                scale: isPendingCaptured ? 0.88 : isSelected ? 1.07 : 1,
              }}
              transition={{
                duration: isJustMovedHere && activeSlide ? (activeSlide.isJump ? 0.22 : 0.17) : 0.14,
                ease: [0.22, 1, 0.36, 1],
              }}
              className={`relative flex h-[82%] w-[82%] items-center justify-center rounded-full ${
                isJustMovedHere ? 'z-30' : isSelected ? 'z-20' : 'z-10'
              } ${isPendingCaptured ? 'opacity-30 grayscale' : 'opacity-100'}`}
              style={{
                background:
                  piece.color === 'red'
                    ? 'radial-gradient(circle at 34% 26%, #EE5257 0%, #C62828 48%, #881414 100%)'
                    : 'radial-gradient(circle at 34% 26%, #45403B 0%, #221E1B 52%, #0C0A09 100%)',
                boxShadow: isSelected
                  ? piece.color === 'red'
                    ? '0 0 0 3px #E5B869, 0 6px 0 #5E0E0E, 0 12px 22px rgba(0, 0, 0, 0.78)'
                    : '0 0 0 3px #E5B869, 0 6px 0 #040303, 0 12px 22px rgba(0, 0, 0, 0.78)'
                  : isMandatoryPiece
                    ? piece.color === 'red'
                      ? '0 0 0 2.5px rgba(229, 184, 105, 0.92), 0 4px 0 #5E0E0E, 0 7px 12px rgba(0, 0, 0, 0.6)'
                      : '0 0 0 2.5px rgba(229, 184, 105, 0.92), 0 4px 0 #040303, 0 7px 12px rgba(0, 0, 0, 0.6)'
                    : piece.color === 'red'
                      ? '0 3.5px 0 #5E0E0E, 0 6px 10px rgba(0, 0, 0, 0.6), inset 0 1.5px 1px rgba(255, 255, 255, 0.22)'
                      : '0 3.5px 0 #040303, 0 6px 10px rgba(0, 0, 0, 0.65), inset 0 1.5px 1px rgba(255, 255, 255, 0.14)',
              }}
            >
              {/* Outer lathe groove */}
              <div
                className={`flex h-[74%] w-[74%] items-center justify-center rounded-full border ${
                  piece.color === 'red'
                    ? 'border-[#FCA5A5]/28 bg-black/15'
                    : 'border-[#D6CEC2]/20 bg-black/30'
                } ${piece.type === 'king' ? 'border-[#E5B869]/70' : ''}`}
              >
                {/* Inner lathe groove */}
                <div
                  className={`flex h-[68%] w-[68%] items-center justify-center rounded-full border ${
                    piece.color === 'red'
                      ? 'border-[#FCA5A5]/18'
                      : 'border-[#D6CEC2]/14'
                  } ${piece.type === 'king' ? 'border-[#E5B869]/50 bg-[#E5B869]/12' : ''}`}
                >
                  {piece.type === 'king' && (
                    <Crown
                      className="h-[74%] w-[74%] text-[#E5B869] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                      strokeWidth={2.3}
                    />
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </button>,
      );
    }
  }

  return (
    <div className="board-touch-lock w-full max-w-[min(94vw,504px)] mx-auto">
      <div
        className="rounded-2xl p-2.5 sm:p-3 border border-[#42362B] shadow-[0_24px_54px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.08)]"
        style={{
          background: 'linear-gradient(160deg, #2B231C 0%, #1C1713 100%)',
        }}
      >
        <div className="grid grid-cols-8 overflow-hidden rounded-xl border border-[#544537] ring-1 ring-black/60 shadow-inner">
          {squares}
        </div>
      </div>
    </div>
  );
};
