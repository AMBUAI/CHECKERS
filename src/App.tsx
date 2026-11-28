import { useState } from 'react';
import {
  BookOpen,
  Cpu,
  Crown,
  Globe,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BotModeView } from './components/BotModeView';
import { MultiplayerView } from './components/MultiplayerView';
import { RulesModal } from './components/RulesModal';
import { isSoundEnabled, setSoundEnabled } from './utils/sound';
import { useFullscreen } from './utils/useFullscreen';

type Screen = 'dashboard' | 'multiplayer' | 'bot';

export function App() {
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [sound, setSound] = useState<boolean>(() => isSoundEnabled());
  const [showRules, setShowRules] = useState(false);
  const { isFullscreen, toggleFullscreen, supported: fullscreenSupported } = useFullscreen();

  const handleToggleSound = () => {
    const next = !sound;
    setSound(next);
    setSoundEnabled(next);
  };

  if (screen === 'bot') {
    return (
      <BotModeView
        soundEnabled={sound}
        onToggleSound={handleToggleSound}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        fullscreenSupported={fullscreenSupported}
        onExitToDashboard={() => setScreen('dashboard')}
      />
    );
  }

  if (screen === 'multiplayer') {
    return (
      <MultiplayerView
        soundEnabled={sound}
        onToggleSound={handleToggleSound}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        fullscreenSupported={fullscreenSupported}
        onExitToDashboard={() => setScreen('dashboard')}
      />
    );
  }

  return (
    <div className="min-h-dvh flex flex-col tabletop-bg text-[#F2EFE9]">
      {/* Header Bar */}
      <header className="w-full max-w-5xl mx-auto flex items-center justify-between gap-4 px-5 py-4">
        <span className="font-display text-lg font-bold tracking-tight text-[#F4F0E8] whitespace-nowrap shrink-0">
          Checkers
        </span>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowRules(true)}
            className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-[#1A1613] border border-[#322B24] px-3.5 text-xs font-semibold text-[#D8D0C4] shadow-[0_2px_0_#080706] hover:text-[#E5B869] hover:border-[#493E34] active:translate-y-[1px] active:shadow-none transition-all whitespace-nowrap"
            aria-label="Game Rules"
          >
            <BookOpen className="h-4 w-4 shrink-0" />
            <span>Rules</span>
          </button>

          <button
            type="button"
            onClick={handleToggleSound}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#1A1613] border border-[#322B24] text-[#B8AFA3] shadow-[0_2px_0_#080706] hover:text-[#F4F0E8] hover:border-[#493E34] active:translate-y-[1px] active:shadow-none transition-all"
            aria-label={sound ? 'Mute sound' : 'Enable sound'}
            title={sound ? 'Mute sound' : 'Enable sound'}
          >
            {sound ? <Volume2 className="h-[18px] w-[18px]" /> : <VolumeX className="h-[18px] w-[18px]" />}
          </button>

          {fullscreenSupported && (
            <button
              type="button"
              onClick={toggleFullscreen}
              className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#1A1613] border border-[#322B24] px-3.5 text-xs font-semibold text-[#D8D0C4] shadow-[0_2px_0_#080706] hover:text-[#E5B869] hover:border-[#493E34] active:translate-y-[1px] active:shadow-none transition-all whitespace-nowrap shrink-0"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">Exit Fullscreen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">Fullscreen</span>
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {/* Main Responsive Stage: Mobile thumb-zone stack / Desktop balanced 2-column showcase */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-5 py-4 md:py-10 flex flex-col justify-between md:grid md:grid-cols-12 md:items-center md:gap-12">
        {/* Showcase Board (Top on mobile, Right on desktop) */}
        <section
          aria-hidden="true"
          className="md:col-span-6 md:order-2 my-auto flex flex-col items-center justify-center py-2 md:py-0"
        >
          <div className="relative">
            {/* Soft warm studio glow */}
            <div
              className="pointer-events-none absolute -inset-6 rounded-full opacity-45 blur-2xl"
              style={{
                background:
                  'radial-gradient(circle, rgba(229,184,105,0.22) 0%, rgba(198,40,40,0.08) 55%, transparent 75%)',
              }}
            />

            <div
              className="relative rounded-2xl p-2.5 sm:p-3 border border-[#45392D] shadow-[0_28px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.09)]"
              style={{
                background: 'linear-gradient(155deg, #2D241C 0%, #1B1612 100%)',
              }}
            >
              <div className="grid grid-cols-4 w-44 h-44 sm:w-52 sm:h-52 md:w-72 md:h-72 overflow-hidden rounded-xl border border-[#574738] ring-1 ring-black/60">
                {Array.from({ length: 16 }).map((_, idx) => {
                  const r = Math.floor(idx / 4);
                  const c = idx % 4;
                  const dark = (r + c) % 2 === 1;
                  const isBlackKing = r === 1 && c === 2;
                  const isRedKing = r === 2 && c === 1;
                  const isBlackMan = r === 0 && c === 1;
                  const isRedMan = r === 3 && c === 2;
                  const hasPiece = isBlackKing || isRedKing || isBlackMan || isRedMan;
                  const isRed = isRedKing || isRedMan;
                  const isKing = isBlackKing || isRedKing;

                  return (
                    <div
                      key={idx}
                      style={{
                        background: dark
                          ? 'linear-gradient(155deg, #191512 0%, #110E0C 100%)'
                          : 'linear-gradient(155deg, #4C3D2F 0%, #3C3024 100%)',
                      }}
                      className="relative flex items-center justify-center"
                    >
                      {r === 1 && c === 0 && (
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80 shadow-[0_0_8px_rgba(52,211,153,0.6)]" />
                      )}
                      {hasPiece && (
                        <div
                          className="flex h-[78%] w-[78%] items-center justify-center rounded-full"
                          style={{
                            background: isRed
                              ? 'radial-gradient(circle at 34% 26%, #EE5257 0%, #C62828 48%, #881414 100%)'
                              : 'radial-gradient(circle at 34% 26%, #45403B 0%, #221E1B 52%, #0C0A09 100%)',
                            boxShadow: isBlackKing
                              ? '0 0 0 2px #E5B869, 0 3.5px 0 #040303, 0 6px 12px rgba(0,0,0,0.75)'
                              : isRed
                                ? '0 3.5px 0 #5E0E0E, 0 6px 10px rgba(0,0,0,0.65), inset 0 1px 1px rgba(255,255,255,0.2)'
                                : '0 3.5px 0 #040303, 0 6px 10px rgba(0,0,0,0.65), inset 0 1px 1px rgba(255,255,255,0.14)',
                          }}
                        >
                          <div
                            className={`flex h-[72%] w-[72%] items-center justify-center rounded-full border ${
                              isKing
                                ? 'border-[#E5B869]/75 bg-[#E5B869]/12'
                                : isRed
                                  ? 'border-[#FCA5A5]/25'
                                  : 'border-[#D6CEC2]/20'
                            }`}
                          >
                            {isKing && (
                              <Crown
                                className="h-[58%] w-[58%] text-[#E5B869] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                                strokeWidth={2.3}
                              />
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Left Column: Title + Exactly Two Tactile Game Mode Buttons */}
        <section className="md:col-span-6 md:order-1 flex flex-col gap-6 pt-4 pb-3 md:py-0">
          <div className="text-center md:text-left">
            <h1 className="font-display text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight text-[#F4F0E8] text-balance leading-[1.1]">
              American Checkers
            </h1>
            <p className="mt-2.5 text-sm sm:text-base text-[#A89E92] max-w-md mx-auto md:mx-0">
              Standard 8×8 rules, mandatory jumps, and tournament play online or against five AI tiers.
            </p>
          </div>

          <div className="flex flex-col gap-3.5" aria-label="Game Modes">
            <button
              type="button"
              onClick={() => setScreen('multiplayer')}
              className="w-full min-h-[78px] rounded-2xl px-5 py-4 text-left text-[#120F0C] shadow-[0_4px_0_#9A7026,0_14px_30px_rgba(0,0,0,0.48)] transition-all hover:brightness-105 active:translate-y-[3px] active:shadow-[0_1px_0_#9A7026] flex items-center justify-between gap-4"
              style={{
                background: 'linear-gradient(180deg, #ECC77E 0%, #D9A74E 100%)',
              }}
            >
              <div className="min-w-0">
                <div className="font-display text-lg font-bold tracking-tight whitespace-nowrap">
                  ONLINE MULTIPLAYER
                </div>
                <div className="mt-0.5 text-xs font-medium text-[#3D3224]">
                  Host or join a live 2-player match with a room code
                </div>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#14110E]/12 text-[#120F0C]">
                <Globe className="h-5 w-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setScreen('bot')}
              className="w-full min-h-[78px] rounded-2xl border border-[#342C25] px-5 py-4 text-left shadow-[0_4px_0_#080706,0_14px_30px_rgba(0,0,0,0.45)] transition-all hover:border-[#E5B869]/55 active:translate-y-[3px] active:shadow-[0_1px_0_#080706] flex items-center justify-between gap-4"
              style={{
                background: 'linear-gradient(180deg, #1E1915 0%, #15120F 100%)',
              }}
            >
              <div className="min-w-0">
                <div className="font-display text-lg font-bold tracking-tight text-[#F4F0E8] whitespace-nowrap">
                  VS BOT
                </div>
                <div className="mt-0.5 text-xs text-[#9E9589]">
                  Five calibrated AI tiers from Beginner to Expert
                </div>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#26201A] border border-[#3E352D] text-[#E5B869]">
                <Cpu className="h-5 w-5" />
              </div>
            </button>
          </div>
        </section>
      </main>

      <footer className="w-full max-w-5xl mx-auto px-5 py-4 text-center border-t border-[#1D1916]">
        <p className="text-xs tracking-wide text-[#8C8378]">
          Developed by{' '}
          <span className="font-display font-semibold text-[#D9B675]">PRAKALP STUDIOS</span>
        </p>
      </footer>

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
    </div>
  );
}

export default App;
