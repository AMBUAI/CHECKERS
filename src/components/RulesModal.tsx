import React from 'react';
import { X, Crown } from 'lucide-react';

interface RulesModalProps {
  onClose: () => void;
}

const RULES = [
  {
    title: 'Setup & Movement',
    detail: '12 pieces per player on dark squares. Black moves first. Men move diagonally forward by one square.',
  },
  {
    title: 'Mandatory Captures',
    detail: 'If a jump is available, you must capture. Multi-jumps with the same piece continue until no further jumps exist.',
  },
  {
    title: 'Kings',
    detail: 'Reaching the opponent’s back row crowns a King. Kings move and capture diagonally forward or backward by one square/jump.',
  },
  {
    title: 'Win & Draw',
    detail: 'Win by capturing all opponent pieces or leaving them with no legal moves. Threefold repetition or 40 moves without progress ends in a draw.',
  },
];

export const RulesModal: React.FC<RulesModalProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-modal-enter w-full max-w-md rounded-2xl bg-[#161311] border border-[#352E27] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#29231E]">
          <div className="flex items-center gap-2.5">
            <Crown className="h-5 w-5 text-[#E5B869]" />
            <h2
              id="rules-modal-title"
              className="font-display text-lg font-bold tracking-tight text-[#F4F0E8]"
            >
              American Checkers Rules
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#1E1A16] border border-[#342C25] text-[#B8AFA3] hover:text-[#F4F0E8]"
            aria-label="Close rules"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-3.5">
          {RULES.map((rule, idx) => (
            <div key={rule.title} className="flex items-start gap-3">
              <span className="font-mono-tabular text-xs font-bold text-[#E5B869] mt-0.5 shrink-0">
                0{idx + 1}
              </span>
              <div>
                <h3 className="text-sm font-semibold text-[#F4F0E8]">{rule.title}</h3>
                <p className="mt-0.5 text-xs text-[#A89E92] leading-relaxed">{rule.detail}</p>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 min-h-[46px] w-full rounded-xl bg-[#E5B869] px-5 text-sm font-semibold text-[#120F0C] shadow-[0_3px_0_#9A7026] active:translate-y-[2px] active:shadow-none transition-all"
        >
          Got It
        </button>
      </div>
    </div>
  );
};
