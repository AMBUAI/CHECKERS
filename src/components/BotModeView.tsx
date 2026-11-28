import React, { useEffect, useRef, useState } from 'react';
import { Cpu, Flag } from 'lucide-react';
import {
  GameState,
  Player,
  Position,
  applyStepMove,
  countPieces,
  createInitialGameState,
  getLegalSteps,
  hasMandatoryCapture,
  opponentOf,
  samePos,
} from '../../shared/checkersEngine';
import { BOT_DIFFICULTIES, BotDifficulty, chooseBotMove, getDifficultyConfig } from '../../shared/checkersAI';
import { CheckersBoard } from './CheckersBoard';
import { MatchResultCard } from './MatchResultCard';
import { PlayerStatusStrip } from './PlayerStatusStrip';
import { TopBar } from './TopBar';
import { triggerHaptic } from '../utils/haptics';
import {
  playCaptureSound,
  playDefeatSound,
  playIllegalSound,
  playKingSound,
  playMoveSound,
  playVictorySound,
} from '../utils/sound';

interface BotModeViewProps {
  soundEnabled: boolean;
  onToggleSound: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  fullscreenSupported: boolean;
  onExitToDashboard: () => void;
}

type ColorPreference = 'black' | 'red' | 'random';

export const BotModeView: React.FC<BotModeViewProps> = ({
  soundEnabled,
  onToggleSound,
  isFullscreen,
  onToggleFullscreen,
  fullscreenSupported,
  onExitToDashboard,
}) => {
  const [difficulty, setDifficulty] = useState<BotDifficulty>('casual');
  const [colorPref, setColorPref] = useState<ColorPreference>('black');
  const [phase, setPhase] = useState<'setup' | 'playing'>('setup');

  const [myColor, setMyColor] = useState<Player>('black');
  const [gameState, setGameState] = useState<GameState>(() => createInitialGameState());
  const [selectedPos, setSelectedPos] = useState<Position | null>(null);
  const [botThinking, setBotThinking] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [hintText, setHintText] = useState<string | null>(null);

  const timersRef = useRef<number[]>([]);
  const gameSessionRef = useRef(0);

  const clearScheduledTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  };

  useEffect(() => {
    return () => clearScheduledTimers();
  }, []);

  const startNewBotMatch = (chosenPref: ColorPreference = colorPref) => {
    clearScheduledTimers();
    gameSessionRef.current += 1;
    const assignedColor: Player =
      chosenPref === 'random' ? (Math.random() < 0.5 ? 'black' : 'red') : chosenPref;

    setMyColor(assignedColor);
    setGameState(createInitialGameState());
    setSelectedPos(null);
    setBotThinking(false);
    setConfirmResign(false);
    setHintText(null);
    setPhase('playing');
  };

  useEffect(() => {
    if (phase !== 'playing') return;
    if (gameState.status !== 'playing') return;
    if (gameState.turn === myColor) return;

    const sessionId = gameSessionRef.current;
    setBotThinking(true);
    setSelectedPos(null);

    const thinkTimer = window.setTimeout(() => {
      if (gameSessionRef.current !== sessionId) return;
      const chosenMove = chooseBotMove(gameState, difficulty);
      if (!chosenMove) {
        setBotThinking(false);
        return;
      }

      let currentState = gameState;
      const hops = chosenMove.path.length - 1;

      const runHop = (hopIdx: number) => {
        if (gameSessionRef.current !== sessionId) return;
        const from = chosenMove.path[hopIdx];
        const to = chosenMove.path[hopIdx + 1];
        const res = applyStepMove(currentState, from, to);
        if (!res.ok) {
          setBotThinking(false);
          return;
        }
        currentState = res.state;
        setGameState(currentState);

        if (res.promoted) {
          playKingSound();
          triggerHaptic([12, 30, 14]);
        } else if (chosenMove.captured.length > 0) {
          playCaptureSound();
          triggerHaptic(14);
        } else {
          playMoveSound();
        }

        if (hopIdx + 1 < hops) {
          const nextTimer = window.setTimeout(() => runHop(hopIdx + 1), 300);
          timersRef.current.push(nextTimer);
        } else {
          setBotThinking(false);
          if (currentState.status === 'ended') {
            if (currentState.winner === myColor) playVictorySound();
            else if (currentState.winner !== 'draw') playDefeatSound();
          }
        }
      };

      runHop(0);
    }, 390);

    timersRef.current.push(thinkTimer);
  }, [phase, gameState, myColor, difficulty]);

  const legalSteps =
    phase === 'playing' && gameState.status === 'playing' && gameState.turn === myColor && !botThinking
      ? getLegalSteps(gameState)
      : [];

  useEffect(() => {
    if (
      phase === 'playing' &&
      gameState.status === 'playing' &&
      gameState.turn === myColor &&
      gameState.pendingCapture
    ) {
      setSelectedPos(gameState.pendingCapture.piecePos);
    }
  }, [phase, gameState.pendingCapture, gameState.turn, gameState.status, myColor]);

  const handleSquareTap = (pos: Position) => {
    if (phase !== 'playing' || gameState.status !== 'playing') return;
    if (gameState.turn !== myColor || botThinking) return;

    setHintText(null);

    if (selectedPos) {
      const targetStep = legalSteps.find(
        (s) => samePos(s.from, selectedPos) && samePos(s.to, pos),
      );
      if (targetStep) {
        const res = applyStepMove(gameState, selectedPos, pos);
        if (res.ok) {
          setGameState(res.state);
          if (res.promoted) {
            playKingSound();
            triggerHaptic([12, 30, 16]);
          } else if (targetStep.captured) {
            playCaptureSound();
            triggerHaptic(14);
          } else {
            playMoveSound();
            triggerHaptic(6);
          }

          if (res.turnEnded) {
            setSelectedPos(null);
            if (res.state.status === 'ended') {
              if (res.state.winner === myColor) playVictorySound();
              else if (res.state.winner !== 'draw') playDefeatSound();
            }
          } else {
            setSelectedPos(res.state.pendingCapture?.piecePos ?? null);
          }
          return;
        }
      }
    }

    if (gameState.pendingCapture) {
      setSelectedPos(gameState.pendingCapture.piecePos);
      setHintText('Continue jumping with the highlighted piece.');
      playIllegalSound();
      triggerHaptic([18, 25, 18]);
      return;
    }

    const tappedPiece = gameState.board[pos.r][pos.c];
    if (tappedPiece && tappedPiece.color === myColor) {
      const pieceMoves = legalSteps.filter((s) => samePos(s.from, pos));
      if (pieceMoves.length > 0) {
        setSelectedPos(selectedPos && samePos(selectedPos, pos) ? null : pos);
        triggerHaptic(5);
      } else if (hasMandatoryCapture(gameState)) {
        setHintText('Capture is mandatory. Select a highlighted piece.');
        playIllegalSound();
        triggerHaptic([18, 25, 18]);
      }
      return;
    }

    if (selectedPos) {
      setSelectedPos(null);
    }
  };

  const handleResign = () => {
    clearScheduledTimers();
    gameSessionRef.current += 1;
    setBotThinking(false);
    setConfirmResign(false);
    setGameState((prev) => ({
      ...prev,
      status: 'ended',
      winner: opponentOf(myColor),
      endReason: 'resignation',
    }));
    playDefeatSound();
  };

  const diffConfig = getDifficultyConfig(difficulty);
  const diffIndex = BOT_DIFFICULTIES.findIndex((d) => d.id === difficulty) + 1;

  if (phase === 'setup') {
    return (
      <div className="min-h-dvh flex flex-col tabletop-bg text-[#F2EFE9]">
        <TopBar
          title="VS Bot"
          onBack={onExitToDashboard}
          backLabel="Back to Dashboard"
          soundEnabled={soundEnabled}
          onToggleSound={onToggleSound}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          fullscreenSupported={fullscreenSupported}
        />

        <main className="flex-1 w-full max-w-md mx-auto px-4 py-6 flex flex-col justify-between gap-6">
          <div className="flex flex-col gap-6">
            <section>
              <div className="flex items-baseline justify-between gap-2 mb-3">
                <h2 className="font-display text-sm font-semibold text-[#F4F0E8]">
                  Bot Difficulty
                </h2>
                <span className="text-xs text-[#9E9589]">Estimated rating ranges</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {BOT_DIFFICULTIES.map((level, idx) => {
                  const active = difficulty === level.id;
                  return (
                    <button
                      key={level.id}
                      type="button"
                      onClick={() => setDifficulty(level.id)}
                      className={`min-h-[56px] rounded-xl px-3.5 py-2.5 border text-left transition-all active:translate-y-[1px] ${
                        idx === 4 ? 'col-span-2 sm:col-span-1' : ''
                      } ${
                        active
                          ? 'bg-[#241D17] border-[#E5B869] text-[#F4F0E8] shadow-[0_3px_0_#9A7026,0_6px_16px_rgba(0,0,0,0.45)]'
                          : 'bg-[#171310] border-[#2E2720] text-[#B8AFA3] shadow-[0_2px_0_#0A0807] hover:border-[#493E33] hover:text-[#F4F0E8]'
                      }`}
                    >
                      <div className="font-display text-sm font-semibold whitespace-nowrap">
                        {level.label}
                      </div>
                      <div
                        className={`font-mono-tabular text-[11px] mt-0.5 whitespace-nowrap ${
                          active ? 'text-[#E5B869]' : 'text-[#857C71]'
                        }`}
                      >
                        {level.ratingRange}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-3.5 rounded-xl bg-[#14110F] border border-[#2B241E] px-4 py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-display text-sm font-semibold text-[#F4F0E8]">
                    {diffConfig.label}
                  </span>
                  <div className="flex items-center gap-2.5">
                    {/* 5-bar strength indicator */}
                    <div className="flex items-end gap-1 h-3.5" aria-hidden="true">
                      {[1, 2, 3, 4, 5].map((bar) => (
                        <span
                          key={bar}
                          className={`w-1 rounded-xs transition-colors ${
                            bar <= diffIndex ? 'bg-[#E5B869]' : 'bg-[#2C251E]'
                          }`}
                          style={{ height: `${bar * 20}%` }}
                        />
                      ))}
                    </div>
                    <span className="font-mono-tabular text-xs font-medium text-[#E5B869]">
                      {diffConfig.ratingRange}
                    </span>
                  </div>
                </div>
                <p className="mt-1.5 text-xs text-[#A89E92] leading-relaxed">
                  {diffConfig.description}
                </p>
              </div>
            </section>

            <section>
              <h2 className="font-display text-sm font-semibold text-[#F4F0E8] mb-3">
                Side Selection
              </h2>
              <div className="grid grid-cols-3 gap-2.5">
                {(
                  [
                    { id: 'black', label: 'Black', sub: 'Moves 1st' },
                    { id: 'red', label: 'Red', sub: 'Moves 2nd' },
                    { id: 'random', label: 'Random', sub: 'Fair draw' },
                  ] as const
                ).map((opt) => {
                  const active = colorPref === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setColorPref(opt.id)}
                      className={`min-h-[56px] rounded-xl px-3 py-2.5 border text-center transition-all active:translate-y-[1px] ${
                        active
                          ? 'bg-[#241D17] border-[#E5B869] text-[#F4F0E8] shadow-[0_3px_0_#9A7026]'
                          : 'bg-[#171310] border-[#2E2720] text-[#B8AFA3] shadow-[0_2px_0_#0A0807] hover:border-[#493E33]'
                      }`}
                    >
                      <div className="text-sm font-semibold whitespace-nowrap">{opt.label}</div>
                      <div className="text-[11px] text-[#8E857A] whitespace-nowrap">{opt.sub}</div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          <div className="pt-2 pb-2">
            <button
              type="button"
              onClick={() => startNewBotMatch(colorPref)}
              className="min-h-[54px] w-full flex items-center justify-center gap-2.5 rounded-xl px-6 py-3.5 text-base font-semibold text-[#120F0C] shadow-[0_4px_0_#9A7026,0_14px_28px_rgba(0,0,0,0.45)] transition-all hover:brightness-105 active:translate-y-[3px] active:shadow-[0_1px_0_#9A7026]"
              style={{
                background: 'linear-gradient(180deg, #ECC77E 0%, #D9A74E 100%)',
              }}
            >
              <Cpu className="h-5 w-5 shrink-0" />
              <span>Start Match</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  const counts = countPieces(gameState.board);
  const botColor = opponentOf(myColor);
  const myCount = myColor === 'black' ? counts.black : counts.red;
  const myKings = myColor === 'black' ? counts.blackKings : counts.redKings;
  const botCount = botColor === 'black' ? counts.black : counts.red;
  const botKings = botColor === 'black' ? counts.blackKings : counts.redKings;

  const mandatory =
    gameState.status === 'playing' &&
    gameState.turn === myColor &&
    !botThinking &&
    hasMandatoryCapture(gameState);

  return (
    <div className="min-h-dvh flex flex-col tabletop-bg text-[#F2EFE9]">
      <TopBar
        title={`Bot · ${diffConfig.label}`}
        subtitle={
          <span className="font-mono-tabular">
            {diffConfig.ratingRange} · Move {Math.ceil(gameState.moveNumber / 2)}
          </span>
        }
        onBack={() => {
          clearScheduledTimers();
          gameSessionRef.current += 1;
          onExitToDashboard();
        }}
        backLabel="Back to Dashboard"
        soundEnabled={soundEnabled}
        onToggleSound={onToggleSound}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
        fullscreenSupported={fullscreenSupported}
      />

      <main className="flex-1 w-full max-w-xl mx-auto px-3 py-3 flex flex-col justify-between gap-2.5">
        <PlayerStatusStrip
          name={`Bot (${diffConfig.label})`}
          color={botColor}
          piecesRemaining={botCount}
          kingsCount={botKings}
          capturedOpponentCount={12 - myCount}
          isTurn={gameState.status === 'playing' && gameState.turn === botColor}
          subtitle={botThinking ? 'Calculating move…' : undefined}
        />

        <div className="flex flex-col gap-2">
          <div className="min-h-[22px] flex items-center justify-center text-center px-2">
            {hintText ? (
              <span className="text-xs font-medium text-[#E5B869]">{hintText}</span>
            ) : gameState.pendingCapture && gameState.turn === myColor ? (
              <span className="text-xs font-medium text-[#E5B869]">
                Multi-jump active · Complete capture with the same piece
              </span>
            ) : mandatory ? (
              <span className="text-xs font-medium text-[#E5B869]">
                Mandatory capture available
              </span>
            ) : gameState.status === 'playing' ? (
              <span className="text-xs text-[#9E9589]">
                {gameState.turn === myColor ? 'Your turn · Tap a piece to move' : 'Bot is moving…'}
              </span>
            ) : null}
          </div>

          <CheckersBoard
            gameState={gameState}
            perspective={myColor}
            selectedPos={selectedPos}
            legalSteps={legalSteps}
            interactive={gameState.status === 'playing' && gameState.turn === myColor && !botThinking}
            onSquareTap={handleSquareTap}
          />
        </div>

        <div className="w-full max-w-[min(94vw,504px)] mx-auto flex flex-col gap-2.5">
          <PlayerStatusStrip
            name="You"
            color={myColor}
            piecesRemaining={myCount}
            kingsCount={myKings}
            capturedOpponentCount={12 - botCount}
            isTurn={gameState.status === 'playing' && gameState.turn === myColor}
          />

          {gameState.status === 'playing' && (
            <div className="flex items-center justify-between gap-2.5 pb-1">
              {!confirmResign ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      clearScheduledTimers();
                      gameSessionRef.current += 1;
                      setPhase('setup');
                    }}
                    className="min-h-[44px] flex-1 rounded-xl bg-[#1A1613] border border-[#322B24] px-5 py-2.5 text-xs font-semibold text-[#D6CEC2] shadow-[0_2px_0_#080706] hover:bg-[#231E1A] active:translate-y-[1px] active:shadow-none transition-all whitespace-nowrap"
                  >
                    Change Level
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResign(true)}
                    className="min-h-[44px] flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#1C1212] border border-[#422323] px-5 py-2.5 text-xs font-semibold text-red-300 shadow-[0_2px_0_#090505] hover:bg-red-950/45 active:translate-y-[1px] active:shadow-none transition-all whitespace-nowrap"
                  >
                    <Flag className="h-3.5 w-3.5 shrink-0" />
                    <span>Resign</span>
                  </button>
                </>
              ) : (
                <div className="w-full flex items-center justify-between gap-2 rounded-xl bg-[#1B1212] border border-red-500/40 px-3.5 py-2">
                  <span className="text-xs text-red-200 font-medium">Forfeit this match?</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmResign(false)}
                      className="min-h-[38px] px-4 rounded-lg bg-[#241E1A] text-xs font-medium text-[#E6E0D4]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleResign}
                      className="min-h-[38px] px-4 rounded-lg bg-red-600 text-xs font-semibold text-white"
                    >
                      Resign
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {gameState.status === 'ended' && (
        <MatchResultCard
          winner={gameState.winner}
          endReason={gameState.endReason}
          myColor={myColor}
          mode="bot"
          onPlayAgain={() => startNewBotMatch(colorPref)}
          onDashboard={() => {
            clearScheduledTimers();
            gameSessionRef.current += 1;
            onExitToDashboard();
          }}
        />
      )}
    </div>
  );
};
