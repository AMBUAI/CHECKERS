import React from 'react';
import { ArrowLeft, Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';

interface TopBarProps {
  title: string;
  subtitle?: React.ReactNode;
  onBack: () => void;
  backLabel?: string;
  soundEnabled: boolean;
  onToggleSound: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  fullscreenSupported?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  title,
  subtitle,
  onBack,
  backLabel = 'Back',
  soundEnabled,
  onToggleSound,
  isFullscreen,
  onToggleFullscreen,
  fullscreenSupported = true,
}) => {
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 py-2.5 bg-[#0C0B0A]/92 backdrop-blur-md border-b border-[#25201B]">
      <button
        type="button"
        onClick={onBack}
        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#1A1613] border border-[#322B24] text-[#E6E0D4] shadow-[0_2px_0_#090807] hover:bg-[#231E1A] hover:border-[#493E34] active:translate-y-[1px] active:shadow-none transition-all"
        aria-label={backLabel}
      >
        <ArrowLeft className="h-5 w-5" />
      </button>

      <div className="min-w-0 text-center">
        <h1 className="font-display text-base font-semibold tracking-tight text-[#F4F0E8] truncate">
          {title}
        </h1>
        {subtitle && (
          <div className="text-[11px] text-[#9E9589] truncate">{subtitle}</div>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleSound}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#1A1613] border border-[#322B24] text-[#B8AFA3] shadow-[0_2px_0_#090807] hover:text-[#F4F0E8] hover:border-[#493E34] active:translate-y-[1px] active:shadow-none transition-all"
          aria-label={soundEnabled ? 'Mute sound' : 'Enable sound'}
          title={soundEnabled ? 'Mute sound' : 'Enable sound'}
        >
          {soundEnabled ? <Volume2 className="h-[18px] w-[18px]" /> : <VolumeX className="h-[18px] w-[18px]" />}
        </button>

        {fullscreenSupported && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#1A1613] border border-[#322B24] text-[#B8AFA3] shadow-[0_2px_0_#090807] hover:text-[#E5B869] hover:border-[#493E34] active:translate-y-[1px] active:shadow-none transition-all"
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? (
              <Minimize2 className="h-[18px] w-[18px]" />
            ) : (
              <Maximize2 className="h-[18px] w-[18px]" />
            )}
          </button>
        )}
      </div>
    </header>
  );
};
