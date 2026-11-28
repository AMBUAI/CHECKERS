import React from 'react';
import { Trophy, Minus, ShieldAlert, RotateCcw, LayoutGrid } from 'lucide-react';
import { EndReason, Player } from '../../shared/checkersEngine';

interface MatchResultCardProps {
  winner: Player | 'draw' | null;
  endReason: EndReason | null;
  myColor: Player;
  mode: 'bot' | 'multiplayer';
  rematchState?: {
    myVote: boolean;
    opponentVote: boolean;
    opponentDeclined: boolean;
  };
  onPlayAgain: () => void;
  onDeclineAndExit?: () => void;
  onDashboard: () => void;
}

function formatEndReason(reason: EndReason | null, isWinner: boolean): string {
  switch (reason) {
    case 'no_pieces':
      return isWinner ? 'All opponent pieces captured.' : 'All your pieces were captured.';
    case 'no_moves':
      return isWinner ? 'Opponent has no legal moves remaining.' : 'You have no legal moves remaining.';
    case 'threefold_repetition':
      return 'Draw by threefold position repetition.';
    case 'forty_move_rule':
      return 'Draw by 40-move no-progress rule.';
    case 'draw_agreed':
      return 'Draw agreed by both players.';
    case 'abandonment':
      return isWinner
        ? 'Opponent failed to reconnect before the grace period expired.'
        : 'Match forfeited after disconnection grace period expired.';
    case 'resignation':
      return isWinner ? 'Opponent resigned the match.' : 'You resigned the match.';
    default:
      return 'Match concluded.';
  }
}

export const MatchResultCard: React.FC<MatchResultCardProps> = ({
  winner,
  endReason,
  myColor,
  mode,
  rematchState,
  onPlayAgain,
  onDeclineAndExit,
  onDashboard,
}) => {
  const isDraw = winner === 'draw';
  const isVictory = winner === myColor;

  const title = isDraw ? 'Draw' : isVictory ? 'Victory' : 'Defeat';
  const subtitle = formatEndReason(endReason, isVictory);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="match-result-title"
    >
      <div className="animate-modal-enter w-full max-w-sm rounded-2xl bg-[#161311] border border-[#352E27] p-6 shadow-2xl">
        <div className="flex items-center gap-3.5">
          <div
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${
              isDraw
                ? 'bg-[#221E1A] border-[#3B332C] text-[#D8D0C4]'
                : isVictory
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                  : 'bg-red-500/15 border-red-500/35 text-red-400'
            }`}
          >
            {isDraw ? (
              <Minus className="h-6 w-6" />
            ) : isVictory ? (
              <Trophy className="h-6 w-6" />
            ) : (
              <ShieldAlert className="h-6 w-6" />
            )}
          </div>
          <div className="min-w-0">
            <h2
              id="match-result-title"
              className="font-display text-2xl font-bold tracking-tight text-[#F4F0E8]"
            >
              {title}
            </h2>
            <p className="mt-0.5 text-sm text-[#B3AA9E] leading-snug">{subtitle}</p>
          </div>
        </div>

        {mode === 'multiplayer' && rematchState && (
          <div className="mt-4 rounded-xl bg-[#0E0C0B] border border-[#29231D] px-3.5 py-2.5 text-xs text-[#C8BFB2]">
            {rematchState.myVote && !rematchState.opponentVote && (
              <span>Waiting for opponent to accept Play Again…</span>
            )}
            {!rematchState.myVote && rematchState.opponentVote && (
              <span className="text-[#E5B869] font-medium">
                Opponent wants to play again. Accept to start a new match.
              </span>
            )}
            {!rematchState.myVote && !rematchState.opponentVote && (
              <span className="text-[#9E9589]">
                Both players must agree to start a rematch.
              </span>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onPlayAgain}
            disabled={mode === 'multiplayer' && rematchState?.myVote}
            className="min-h-[48px] w-full flex items-center justify-center gap-2 rounded-xl bg-[#E5B869] px-5 py-3 text-sm font-semibold text-[#120F0C] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] transition-all hover:bg-[#ECC57E] active:translate-y-[1px] disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <RotateCcw className="h-4 w-4 shrink-0" />
            <span>
              {mode === 'multiplayer' && rematchState?.myVote
                ? 'Waiting for Opponent…'
                : mode === 'multiplayer' && rematchState?.opponentVote
                  ? 'Accept Play Again'
                  : 'Play Again'}
            </span>
          </button>

          {mode === 'multiplayer' && rematchState?.opponentVote && !rematchState.myVote && onDeclineAndExit ? (
            <button
              type="button"
              onClick={onDeclineAndExit}
              className="min-h-[46px] w-full flex items-center justify-center gap-2 rounded-xl bg-[#1E1A16] border border-[#342C25] px-5 py-2.5 text-sm font-medium text-[#E6E0D4] transition-colors hover:bg-[#27221D] whitespace-nowrap"
            >
              <span>Decline &amp; Dashboard</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onDashboard}
              className="min-h-[46px] w-full flex items-center justify-center gap-2 rounded-xl bg-[#1E1A16] border border-[#342C25] px-5 py-2.5 text-sm font-medium text-[#E6E0D4] transition-colors hover:bg-[#27221D] whitespace-nowrap"
            >
              <LayoutGrid className="h-4 w-4 shrink-0" />
              <span>Dashboard</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
