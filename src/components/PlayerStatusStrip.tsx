import React from 'react';
import { Player } from '../../shared/checkersEngine';

interface PlayerStatusStripProps {
  name: string;
  color: Player;
  piecesRemaining: number;
  kingsCount: number;
  capturedOpponentCount: number;
  isTurn: boolean;
  subtitle?: string;
}

export const PlayerStatusStrip: React.FC<PlayerStatusStripProps> = ({
  name,
  color,
  piecesRemaining,
  kingsCount,
  capturedOpponentCount,
  isTurn,
  subtitle,
}) => {
  const colorLabel = color === 'black' ? 'Black' : 'Red';
  const oppColor = color === 'black' ? 'red' : 'black';

  return (
    <div
      className={`w-full max-w-[min(94vw,504px)] mx-auto flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 border transition-all duration-150 ${
        isTurn
          ? 'bg-[#1D1814] border-[#E5B869]/75 shadow-[0_6px_20px_rgba(229,184,105,0.1)]'
          : 'bg-[#14110F] border-[#28221D]'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span
          aria-hidden="true"
          className="h-7 w-7 shrink-0 rounded-full border border-white/20"
          style={{
            background:
              color === 'red'
                ? 'radial-gradient(circle at 34% 28%, #E5484D 0%, #B71C1C 62%, #7A1414 100%)'
                : 'radial-gradient(circle at 34% 28%, #413C38 0%, #1F1C1A 60%, #090807 100%)',
            boxShadow: isTurn
              ? '0 0 0 2px rgba(229,184,105,0.7), 0 2px 6px rgba(0,0,0,0.6)'
              : '0 2px 4px rgba(0,0,0,0.5)',
          }}
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-display text-sm font-semibold text-[#F4F0E8] truncate">
              {name}
            </span>
            <span className="text-xs text-[#9E9589] whitespace-nowrap shrink-0">
              · {colorLabel}
            </span>
          </div>
          <div
            className={`text-xs truncate ${
              isTurn ? 'text-[#E5B869] font-medium' : 'text-[#8C8378]'
            }`}
          >
            {subtitle ? subtitle : isTurn ? 'Active turn' : 'Standby'}
          </div>
        </div>
      </div>

      {/* Captured opponent chips + remaining count */}
      <div className="flex items-center gap-3.5 shrink-0">
        {capturedOpponentCount > 0 && (
          <div
            className="hidden xs:flex sm:flex items-center -space-x-1.5"
            aria-label={`${capturedOpponentCount} captured`}
          >
            {Array.from({ length: Math.min(capturedOpponentCount, 6) }).map((_, i) => (
              <span
                key={i}
                className="h-3.5 w-3.5 rounded-full border border-[#0C0B0A]"
                style={{
                  background:
                    oppColor === 'red'
                      ? 'radial-gradient(circle at 35% 30%, #E5484D, #8C1616)'
                      : 'radial-gradient(circle at 35% 30%, #4A443F, #141210)',
                }}
              />
            ))}
            {capturedOpponentCount > 6 && (
              <span className="pl-2 font-mono-tabular text-[11px] font-semibold text-[#A89E92]">
                +{capturedOpponentCount - 6}
              </span>
            )}
          </div>
        )}

        <div className="text-right">
          <div className="font-mono-tabular text-base font-bold text-[#F4F0E8] leading-tight">
            {piecesRemaining}
          </div>
          <div className="text-[11px] text-[#8C8378] leading-tight">
            {kingsCount > 0 ? `${kingsCount}K left` : 'pieces'}
          </div>
        </div>
      </div>
    </div>
  );
};
