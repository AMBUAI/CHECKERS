import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Flag,
  Handshake,
  Loader2,
  Share2,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  Position,
  countPieces,
  getLegalSteps,
  hasMandatoryCapture,
  opponentOf,
  samePos,
} from '../../shared/checkersEngine';
import {
  ClientRoomView,
  ClientToServerMessage,
  ServerToClientMessage,
} from '../../shared/multiplayerTypes';
import { CheckersBoard } from './CheckersBoard';
import { MatchResultCard } from './MatchResultCard';
import { PlayerStatusStrip } from './PlayerStatusStrip';
import { TopBar } from './TopBar';
import { triggerHaptic } from '../utils/haptics';
import {
  playCaptureSound,
  playDefeatSound,
  playIllegalSound,
  playMoveSound,
  playVictorySound,
} from '../utils/sound';

interface MultiplayerViewProps {
  soundEnabled: boolean;
  onToggleSound: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  fullscreenSupported: boolean;
  onExitToDashboard: () => void;
}

type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
type LobbyMode = 'choose' | 'join';

function buildWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

function makeRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const MultiplayerView: React.FC<MultiplayerViewProps> = ({
  soundEnabled,
  onToggleSound,
  isFullscreen,
  onToggleFullscreen,
  fullscreenSupported,
  onExitToDashboard,
}) => {
  const [lobbyMode, setLobbyMode] = useState<LobbyMode>('choose');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [closedNotice, setClosedNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [connState, setConnState] = useState<ConnectionState>('connecting');
  const [room, setRoom] = useState<ClientRoomView | null>(null);
  const [selectedPos, setSelectedPos] = useState<Position | null>(null);
  const [hintText, setHintText] = useState<string | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [graceSecondsLeft, setGraceSecondsLeft] = useState<number | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const playerTokenRef = useRef<string | null>(null);
  const roomCodeRef = useRef<string | null>(null);
  const unmountedRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const inFlightMoveSeqRef = useRef<number | null>(null);
  const prevStepSeqRef = useRef<number>(-1);
  const prevStatusRef = useRef<string | null>(null);
  const pendingActionRef = useRef<ClientToServerMessage | null>(null);

  const sendMessage = useCallback((msg: ClientToServerMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  const connectSocket = useCallback(() => {
    if (unmountedRef.current) return;
    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    setConnState(roomCodeRef.current ? 'reconnecting' : 'connecting');
    const ws = new WebSocket(buildWsUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      if (unmountedRef.current) {
        ws.close();
        return;
      }
      reconnectAttemptRef.current = 0;
      setConnState('connected');

      if (roomCodeRef.current && playerTokenRef.current) {
        ws.send(
          JSON.stringify({
            type: 'reconnect_room',
            roomCode: roomCodeRef.current,
            playerToken: playerTokenRef.current,
          } satisfies ClientToServerMessage),
        );
      } else if (pendingActionRef.current) {
        ws.send(JSON.stringify(pendingActionRef.current));
        pendingActionRef.current = null;
      }
    };

    ws.onmessage = (event) => {
      if (unmountedRef.current) return;
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerToClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'pong') return;

      if (msg.type === 'room_joined') {
        roomCodeRef.current = msg.roomCode;
        playerTokenRef.current = msg.playerToken;
        inFlightMoveSeqRef.current = null;
        setIsSubmitting(false);
        setErrorMsg(null);
        setClosedNotice(null);
        setRoom(msg.room);
        prevStepSeqRef.current = msg.room.stepSeq;
        prevStatusRef.current = msg.room.gameState?.status ?? null;
        return;
      }

      if (msg.type === 'room_state') {
        inFlightMoveSeqRef.current = null;
        setIsSubmitting(false);
        setErrorMsg(null);
        setRoom(msg.room);

        const gs = msg.room.gameState;
        if (gs && msg.room.stepSeq !== prevStepSeqRef.current) {
          if (msg.room.stepSeq > prevStepSeqRef.current) {
            if (gs.lastMove && gs.lastMove.captured.length > 0) {
              playCaptureSound();
              triggerHaptic(14);
            } else {
              playMoveSound();
              triggerHaptic(6);
            }
          }
          prevStepSeqRef.current = msg.room.stepSeq;
        }

        if (gs && gs.status === 'ended' && prevStatusRef.current !== 'ended') {
          if (gs.winner === msg.room.myColor) playVictorySound();
          else if (gs.winner !== 'draw') playDefeatSound();
        }
        prevStatusRef.current = gs?.status ?? null;

        if (gs && msg.room.myColor && gs.turn === msg.room.myColor && gs.pendingCapture) {
          setSelectedPos(gs.pendingCapture.piecePos);
        } else {
          setSelectedPos(null);
        }
        return;
      }

      if (msg.type === 'action_error') {
        inFlightMoveSeqRef.current = null;
        setIsSubmitting(false);
        setErrorMsg(msg.message);
        if (msg.code === 'ILLEGAL_MOVE' || msg.code === 'OUT_OF_TURN') {
          setHintText(msg.message);
          playIllegalSound();
          triggerHaptic([18, 25, 18]);
        }
        if (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'UNAUTHORIZED') {
          if (roomCodeRef.current) {
            roomCodeRef.current = null;
            playerTokenRef.current = null;
            setRoom(null);
            setClosedNotice(msg.message);
          }
        }
        return;
      }

      if (msg.type === 'room_closed') {
        roomCodeRef.current = null;
        playerTokenRef.current = null;
        inFlightMoveSeqRef.current = null;
        setRoom(null);
        setSelectedPos(null);
        setConfirmResign(false);
        setClosedNotice(msg.reason);
      }
    };

    ws.onclose = () => {
      if (unmountedRef.current) return;
      wsRef.current = null;
      inFlightMoveSeqRef.current = null;
      setIsSubmitting(false);

      const attempt = reconnectAttemptRef.current;
      reconnectAttemptRef.current += 1;
      const delay = Math.min(3500, 500 * Math.pow(1.6, attempt));
      setConnState(roomCodeRef.current ? 'reconnecting' : 'disconnected');

      reconnectTimerRef.current = window.setTimeout(() => {
        connectSocket();
      }, delay);
    };

    ws.onerror = () => {};
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    connectSocket();

    const pingInterval = window.setInterval(() => {
      sendMessage({ type: 'ping' });
    }, 15_000);

    return () => {
      unmountedRef.current = true;
      window.clearInterval(pingInterval);
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (roomCodeRef.current && playerTokenRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'leave_room',
            roomCode: roomCodeRef.current,
            playerToken: playerTokenRef.current,
          } satisfies ClientToServerMessage),
        );
      }
      wsRef.current?.close();
    };
  }, [connectSocket, sendMessage]);

  useEffect(() => {
    const deadline = room?.opponent.graceDeadline;
    if (!deadline || room?.opponent.connected || room?.phase !== 'playing') {
      setGraceSecondsLeft(null);
      return;
    }

    const updateCountdown = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setGraceSecondsLeft(remaining);
    };
    updateCountdown();
    const id = window.setInterval(updateCountdown, 500);
    return () => window.clearInterval(id);
  }, [room?.opponent.graceDeadline, room?.opponent.connected, room?.phase]);

  const handleHostMatch = () => {
    setErrorMsg(null);
    setClosedNotice(null);
    setIsSubmitting(true);
    const msg: ClientToServerMessage = { type: 'create_room' };
    if (!sendMessage(msg)) {
      pendingActionRef.current = msg;
      connectSocket();
    }
  };

  const handleJoinMatch = (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCodeInput.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      setErrorMsg('Enter a valid 6-character alphanumeric room code.');
      return;
    }
    setErrorMsg(null);
    setClosedNotice(null);
    setIsSubmitting(true);
    const msg: ClientToServerMessage = { type: 'join_room', roomCode: code };
    if (!sendMessage(msg)) {
      pendingActionRef.current = msg;
      connectSocket();
    }
  };

  const handleLeaveRoom = (exitAfter = false) => {
    if (roomCodeRef.current && playerTokenRef.current) {
      sendMessage({
        type: 'leave_room',
        roomCode: roomCodeRef.current,
        playerToken: playerTokenRef.current,
      });
    }
    roomCodeRef.current = null;
    playerTokenRef.current = null;
    inFlightMoveSeqRef.current = null;
    setRoom(null);
    setSelectedPos(null);
    setConfirmResign(false);
    setErrorMsg(null);
    if (exitAfter) {
      onExitToDashboard();
    }
  };

  const handleCopyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.roomCode);
      setCopiedCode(true);
      triggerHaptic(8);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {}
  };

  const handleShareCode = async () => {
    if (!room) return;
    const shareText = `Join my Checkers match! Room Code: ${room.roomCode}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Checkers Online Match',
          text: shareText,
        });
        return;
      } catch {}
    }
    handleCopyCode();
  };

  const handleSquareTap = (pos: Position) => {
    if (!room || room.phase !== 'playing' || !room.gameState || !room.myColor) return;
    if (room.gameState.status !== 'playing') return;
    if (room.gameState.turn !== room.myColor) return;
    if (connState !== 'connected') return;
    if (inFlightMoveSeqRef.current === room.stepSeq) return;

    setHintText(null);
    const legalSteps = getLegalSteps(room.gameState);

    if (selectedPos) {
      const matched = legalSteps.find(
        (s) => samePos(s.from, selectedPos) && samePos(s.to, pos),
      );
      if (matched) {
        inFlightMoveSeqRef.current = room.stepSeq;
        sendMessage({
          type: 'make_move',
          roomCode: room.roomCode,
          playerToken: playerTokenRef.current!,
          from: selectedPos,
          to: pos,
          requestId: makeRequestId(),
          expectedStepSeq: room.stepSeq,
        });
        return;
      }
    }

    if (room.gameState.pendingCapture) {
      setSelectedPos(room.gameState.pendingCapture.piecePos);
      setHintText('Continue jumping with the highlighted piece.');
      playIllegalSound();
      triggerHaptic([18, 25, 18]);
      return;
    }

    const piece = room.gameState.board[pos.r][pos.c];
    if (piece && piece.color === room.myColor) {
      const pieceMoves = legalSteps.filter((s) => samePos(s.from, pos));
      if (pieceMoves.length > 0) {
        setSelectedPos(selectedPos && samePos(selectedPos, pos) ? null : pos);
        triggerHaptic(5);
      } else if (hasMandatoryCapture(room.gameState)) {
        setHintText('Capture is mandatory. Select a highlighted piece.');
        playIllegalSound();
        triggerHaptic([18, 25, 18]);
      }
      return;
    }

    if (selectedPos) setSelectedPos(null);
  };

  if (closedNotice && !room) {
    return (
      <div className="min-h-dvh flex flex-col tabletop-bg text-[#F2EFE9]">
        <TopBar
          title="Online Multiplayer"
          onBack={onExitToDashboard}
          backLabel="Back to Dashboard"
          soundEnabled={soundEnabled}
          onToggleSound={onToggleSound}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          fullscreenSupported={fullscreenSupported}
        />

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#151210] border border-[#2E2721] p-6 text-center shadow-xl">
            <h2 className="font-display text-xl font-bold text-[#F4F0E8]">Match Ended</h2>
            <p className="mt-2 text-sm text-[#B3AA9E] leading-relaxed">{closedNotice}</p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setClosedNotice(null);
                  setLobbyMode('choose');
                }}
                className="min-h-[48px] w-full rounded-xl px-5 text-sm font-semibold text-[#120F0C] shadow-[0_3px_0_#9A7026] active:translate-y-[2px] active:shadow-none transition-all"
                style={{
                  background: 'linear-gradient(180deg, #ECC77E 0%, #D9A74E 100%)',
                }}
              >
                Host or Join Another Match
              </button>
              <button
                type="button"
                onClick={onExitToDashboard}
                className="min-h-[46px] w-full rounded-xl bg-[#1E1A16] border border-[#342C25] px-5 text-sm font-medium text-[#E6E0D4] shadow-[0_2px_0_#0A0807] hover:bg-[#27221D]"
              >
                Dashboard
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-dvh flex flex-col tabletop-bg text-[#F2EFE9]">
        <TopBar
          title="Online Multiplayer"
          onBack={() => {
            if (lobbyMode === 'join') {
              setLobbyMode('choose');
              setErrorMsg(null);
            } else {
              onExitToDashboard();
            }
          }}
          backLabel="Back"
          soundEnabled={soundEnabled}
          onToggleSound={onToggleSound}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          fullscreenSupported={fullscreenSupported}
        />

        <main className="flex-1 w-full max-w-md mx-auto px-4 py-6 flex flex-col justify-center">
          <div className="mb-5 flex items-center justify-center gap-2 text-xs text-[#9E9589]">
            {connState === 'connected' ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                <span>Server connected</span>
              </>
            ) : (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E5B869]" />
                <span>Connecting to match server…</span>
              </>
            )}
          </div>

          {lobbyMode === 'choose' ? (
            <div className="flex flex-col gap-3.5">
              <button
                type="button"
                onClick={handleHostMatch}
                disabled={isSubmitting}
                className="w-full min-h-[82px] text-left rounded-2xl px-5 py-4 text-[#120F0C] shadow-[0_4px_0_#9A7026,0_14px_28px_rgba(0,0,0,0.45)] transition-all hover:brightness-105 active:translate-y-[3px] active:shadow-[0_1px_0_#9A7026] disabled:opacity-60 flex items-center justify-between gap-4"
                style={{
                  background: 'linear-gradient(180deg, #ECC77E 0%, #D9A74E 100%)',
                }}
              >
                <div>
                  <div className="font-display text-lg font-bold tracking-tight">HOST</div>
                  <p className="mt-0.5 text-xs font-medium text-[#3D3224]">
                    Generate a 6-character room code for a friend
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#14110E]/12">
                  {isSubmitting ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Users className="h-5 w-5" />
                  )}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setLobbyMode('join');
                }}
                className="w-full min-h-[82px] text-left rounded-2xl border border-[#322B24] px-5 py-4 shadow-[0_4px_0_#080706,0_14px_28px_rgba(0,0,0,0.4)] transition-all hover:border-[#E5B869]/55 active:translate-y-[3px] active:shadow-[0_1px_0_#080706] flex items-center justify-between gap-4"
                style={{
                  background: 'linear-gradient(180deg, #1E1915 0%, #15120F 100%)',
                }}
              >
                <div>
                  <div className="font-display text-lg font-bold tracking-tight text-[#F4F0E8]">
                    JOIN
                  </div>
                  <p className="mt-0.5 text-xs text-[#9E9589]">
                    Enter a 6-character code to join an existing room
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#25201A] border border-[#3D342B] text-[#E5B869]">
                  <UserPlus className="h-5 w-5" />
                </div>
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleJoinMatch}
              className="rounded-2xl bg-[#151210] border border-[#2E2721] p-5 flex flex-col gap-4 shadow-xl"
            >
              <div>
                <label
                  htmlFor="room-code-input"
                  className="block font-display text-sm font-semibold text-[#F4F0E8] mb-2.5"
                >
                  Enter 6-Character Room Code
                </label>
                <input
                  id="room-code-input"
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={6}
                  value={joinCodeInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setJoinCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                  }}
                  placeholder="ABC234"
                  className="w-full min-h-[56px] rounded-xl bg-[#0C0B0A] border border-[#383028] px-4 text-center font-mono-tabular text-2xl font-bold tracking-[0.28em] text-[#F4F0E8] placeholder:text-[#4D453D] focus:outline-none focus:border-[#E5B869]"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-950/50 border border-red-500/40 px-3.5 py-2.5 text-xs font-medium text-red-200"
                >
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || joinCodeInput.trim().length !== 6}
                className="min-h-[50px] w-full flex items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-[#120F0C] shadow-[0_3px_0_#9A7026] active:translate-y-[2px] active:shadow-none disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: 'linear-gradient(180deg, #ECC77E 0%, #D9A74E 100%)',
                }}
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>{isSubmitting ? 'Joining…' : 'Join Room'}</span>
              </button>
            </form>
          )}

          {lobbyMode === 'choose' && errorMsg && (
            <div
              role="alert"
              className="mt-4 rounded-xl bg-red-950/50 border border-red-500/40 px-3.5 py-2.5 text-xs font-medium text-red-200 text-center"
            >
              {errorMsg}
            </div>
          )}
        </main>
      </div>
    );
  }

  if (room.phase === 'waiting') {
    return (
      <div className="min-h-dvh flex flex-col tabletop-bg text-[#F2EFE9]">
        <TopBar
          title="Waiting for Opponent"
          onBack={() => handleLeaveRoom(false)}
          backLabel="Cancel Room"
          soundEnabled={soundEnabled}
          onToggleSound={onToggleSound}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          fullscreenSupported={fullscreenSupported}
        />

        <main className="flex-1 w-full max-w-md mx-auto px-4 py-6 flex flex-col justify-center">
          <div className="rounded-2xl bg-[#151210] border border-[#2E2721] p-6 text-center shadow-xl">
            <p className="text-xs font-medium text-[#9E9589]">Share this room code</p>
            <div className="mt-3 rounded-xl bg-[#0C0B0A] border border-[#383028] py-4 px-4 font-mono-tabular text-3xl font-bold tracking-[0.26em] text-[#E5B869] select-all">
              {room.roomCode}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleCopyCode}
                className="min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-[#1E1A16] border border-[#342C25] px-4 text-sm font-medium text-[#F4F0E8] shadow-[0_2px_0_#0A0807] hover:bg-[#27221D] active:translate-y-[1px]"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    <span>Copy Code</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleShareCode}
                className="min-h-[46px] flex items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-[#120F0C] shadow-[0_3px_0_#9A7026] active:translate-y-[2px] active:shadow-none"
                style={{
                  background: 'linear-gradient(180deg, #ECC77E 0%, #D9A74E 100%)',
                }}
              >
                <Share2 className="h-4 w-4" />
                <span>Share</span>
              </button>
            </div>

            <div className="mt-6 pt-5 border-t border-[#28221D] flex items-center justify-center gap-2.5 text-sm text-[#C8BFB2]">
              <Loader2 className="h-4 w-4 animate-spin text-[#E5B869]" />
              <span>Match starts automatically when opponent joins…</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleLeaveRoom(true)}
            className="mt-4 min-h-[46px] w-full rounded-xl bg-[#151210] border border-[#2B241E] px-5 text-sm font-medium text-[#B8AFA3] hover:bg-[#1D1916]"
          >
            Cancel &amp; Return to Dashboard
          </button>
        </main>
      </div>
    );
  }

  const gs = room.gameState!;
  const myColor = room.myColor!;
  const oppColor = opponentOf(myColor);
  const counts = countPieces(gs.board);
  const myCount = myColor === 'black' ? counts.black : counts.red;
  const myKings = myColor === 'black' ? counts.blackKings : counts.redKings;
  const oppCount = oppColor === 'black' ? counts.black : counts.red;
  const oppKings = oppColor === 'black' ? counts.blackKings : counts.redKings;

  const isMyTurn = room.phase === 'playing' && gs.status === 'playing' && gs.turn === myColor;
  const legalSteps = isMyTurn && connState === 'connected' ? getLegalSteps(gs) : [];
  const mandatory = isMyTurn && hasMandatoryCapture(gs);

  const oppSubtitle = !room.opponent.connected
    ? graceSecondsLeft !== null
      ? `Disconnected · ${graceSecondsLeft}s to reconnect`
      : 'Disconnected'
    : undefined;

  return (
    <div className="min-h-dvh flex flex-col tabletop-bg text-[#F2EFE9]">
      <TopBar
        title={room.roomCode}
        subtitle={
          <span className="inline-flex items-center gap-1.5 font-mono-tabular">
            {connState === 'connected' ? (
              <>
                <Wifi className="h-3 w-3 text-emerald-400" />
                <span>Connected · Move {Math.ceil(gs.moveNumber / 2)}</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3 w-3 text-[#E5B869]" />
                <span>Reconnecting…</span>
              </>
            )}
          </span>
        }
        onBack={() => handleLeaveRoom(true)}
        backLabel="Leave Match"
        soundEnabled={soundEnabled}
        onToggleSound={onToggleSound}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
        fullscreenSupported={fullscreenSupported}
      />

      <main className="flex-1 w-full max-w-xl mx-auto px-3 py-3 flex flex-col justify-between gap-2.5">
        <PlayerStatusStrip
          name="Opponent"
          color={oppColor}
          piecesRemaining={oppCount}
          kingsCount={oppKings}
          capturedOpponentCount={12 - myCount}
          isTurn={gs.status === 'playing' && gs.turn === oppColor}
          subtitle={oppSubtitle}
        />

        {room.phase === 'playing' && room.drawOfferFrom === oppColor && (
          <div className="w-full max-w-[min(94vw,504px)] mx-auto flex items-center justify-between gap-2 rounded-xl bg-[#211C16] border border-[#E5B869]/55 px-3.5 py-2">
            <span className="text-xs font-medium text-[#F4E3C1]">
              Opponent offers a draw
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  sendMessage({
                    type: 'respond_draw',
                    roomCode: room.roomCode,
                    playerToken: playerTokenRef.current!,
                    accept: false,
                  })
                }
                className="min-h-[36px] px-3.5 rounded-lg bg-[#2B241E] text-xs font-medium text-[#E6E0D4]"
              >
                Decline
              </button>
              <button
                type="button"
                onClick={() =>
                  sendMessage({
                    type: 'respond_draw',
                    roomCode: room.roomCode,
                    playerToken: playerTokenRef.current!,
                    accept: true,
                  })
                }
                className="min-h-[36px] px-3.5 rounded-lg bg-[#E5B869] text-xs font-semibold text-[#120F0C]"
              >
                Accept
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <div className="min-h-[22px] flex items-center justify-center text-center px-2">
            {connState !== 'connected' ? (
              <span className="text-xs font-medium text-[#E5B869]">
                Connection interrupted · Restoring match state…
              </span>
            ) : hintText ? (
              <span className="text-xs font-medium text-[#E5B869]">{hintText}</span>
            ) : gs.pendingCapture && isMyTurn ? (
              <span className="text-xs font-medium text-[#E5B869]">
                Multi-jump active · Complete capture with the same piece
              </span>
            ) : mandatory ? (
              <span className="text-xs font-medium text-[#E5B869]">
                Mandatory capture available
              </span>
            ) : room.notice ? (
              <span className="text-xs text-[#D6CEC2]">{room.notice}</span>
            ) : gs.status === 'playing' ? (
              <span className="text-xs text-[#9E9589]">
                {isMyTurn ? 'Your turn · Tap a piece to move' : "Waiting for opponent's move"}
              </span>
            ) : null}
          </div>

          <CheckersBoard
            gameState={gs}
            perspective={myColor}
            selectedPos={selectedPos}
            legalSteps={legalSteps}
            interactive={isMyTurn && connState === 'connected'}
            onSquareTap={handleSquareTap}
          />
        </div>

        <div className="w-full max-w-[min(94vw,504px)] mx-auto flex flex-col gap-2.5">
          <PlayerStatusStrip
            name="You"
            color={myColor}
            piecesRemaining={myCount}
            kingsCount={myKings}
            capturedOpponentCount={12 - oppCount}
            isTurn={gs.status === 'playing' && gs.turn === myColor}
          />

          {room.phase === 'playing' && (
            <div className="flex items-center justify-between gap-2.5 pb-1">
              {!confirmResign ? (
                <>
                  <button
                    type="button"
                    disabled={room.drawOfferFrom === myColor}
                    onClick={() =>
                      sendMessage({
                        type: 'offer_draw',
                        roomCode: room.roomCode,
                        playerToken: playerTokenRef.current!,
                      })
                    }
                    className="min-h-[44px] flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#1A1613] border border-[#322B24] px-5 py-2.5 text-xs font-semibold text-[#D6CEC2] shadow-[0_2px_0_#080706] hover:bg-[#231E1A] active:translate-y-[1px] active:shadow-none transition-all disabled:opacity-50 whitespace-nowrap"
                  >
                    <Handshake className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {room.drawOfferFrom === myColor ? 'Draw Offered' : 'Offer Draw'}
                    </span>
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
                      onClick={() => {
                        setConfirmResign(false);
                        sendMessage({
                          type: 'resign',
                          roomCode: room.roomCode,
                          playerToken: playerTokenRef.current!,
                        });
                      }}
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

      {gs.status === 'ended' && (
        <MatchResultCard
          winner={gs.winner}
          endReason={gs.endReason}
          myColor={myColor}
          mode="multiplayer"
          rematchState={room.rematch}
          onPlayAgain={() => {
            if (!playerTokenRef.current) return;
            sendMessage({
              type: 'play_again_vote',
              roomCode: room.roomCode,
              playerToken: playerTokenRef.current,
            });
          }}
          onDeclineAndExit={() => {
            if (playerTokenRef.current) {
              sendMessage({
                type: 'decline_rematch',
                roomCode: room.roomCode,
                playerToken: playerTokenRef.current,
              });
            }
            handleLeaveRoom(true);
          }}
          onDashboard={() => handleLeaveRoom(true)}
        />
      )}
    </div>
  );
};
