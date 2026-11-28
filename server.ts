import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  GameState,
  Player,
  applyStepMove,
  createInitialGameState,
  opponentOf,
} from './shared/checkersEngine';
import {
  ClientRoomView,
  ClientToServerMessage,
  PlayerRole,
  RoomPhase,
  ServerToClientMessage,
} from './shared/multiplayerTypes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const RECONNECT_GRACE_MS = Number(process.env.RECONNECT_GRACE_MS) || 30_000;
const WAITING_ROOM_TTL_MS = 15 * 60_000;
const ENDED_ROOM_TTL_MS = 5 * 60_000;
const BOTH_DISCONNECTED_TTL_MS = 2 * 60_000;
const CLEANUP_INTERVAL_MS = 30_000;
const HEARTBEAT_INTERVAL_MS = 10_000;

interface PlayerSlot {
  role: PlayerRole;
  token: string;
  color: Player | null;
  socket: WebSocket | null;
  connected: boolean;
  graceDeadline: number | null;
  abandonTimer: NodeJS.Timeout | null;
}

interface Room {
  code: string;
  phase: RoomPhase;
  host: PlayerSlot;
  guest: PlayerSlot | null;
  gameState: GameState | null;
  stepSeq: number;
  drawOfferFrom: Player | null;
  rematchVotes: { host: boolean; guest: boolean };
  rematchDeclinedBy: PlayerRole | null;
  processedRequests: Set<string>;
  createdAt: number;
  lastActivityAt: number;
  endedAt: number | null;
}

interface SocketMeta {
  roomCode: string | null;
  role: PlayerRole | null;
  isAlive: boolean;
}

const rooms = new Map<string, Room>();
const socketMetaMap = new WeakMap<WebSocket, SocketMeta>();

function sendMsg(ws: WebSocket | null, msg: ServerToClientMessage): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(msg));
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  throw new Error('Failed to generate unique room code');
}

function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase();
}

function buildClientView(room: Room, viewerRole: PlayerRole, notice: string | null = null): ClientRoomView {
  const me = viewerRole === 'host' ? room.host : room.guest!;
  const opp = viewerRole === 'host' ? room.guest : room.host;
  const oppRole: PlayerRole = viewerRole === 'host' ? 'guest' : 'host';

  return {
    roomCode: room.code,
    phase: room.phase,
    myRole: viewerRole,
    myColor: me.color,
    opponent: {
      present: opp !== null,
      connected: opp ? opp.connected : false,
      graceDeadline: opp ? opp.graceDeadline : null,
    },
    gameState: room.gameState,
    stepSeq: room.stepSeq,
    drawOfferFrom: room.drawOfferFrom,
    rematch: {
      myVote: room.rematchVotes[viewerRole],
      opponentVote: room.rematchVotes[oppRole],
      opponentDeclined: room.rematchDeclinedBy === oppRole,
    },
    notice,
  };
}

function broadcastRoomState(room: Room, notice: string | null = null): void {
  if (room.host.socket) {
    sendMsg(room.host.socket, {
      type: 'room_state',
      room: buildClientView(room, 'host', notice),
    });
  }
  if (room.guest?.socket) {
    sendMsg(room.guest.socket, {
      type: 'room_state',
      room: buildClientView(room, 'guest', notice),
    });
  }
}

function clearSlotTimers(slot: PlayerSlot | null): void {
  if (!slot) return;
  if (slot.abandonTimer) {
    clearTimeout(slot.abandonTimer);
    slot.abandonTimer = null;
  }
}

function destroyRoom(room: Room): void {
  clearSlotTimers(room.host);
  clearSlotTimers(room.guest);
  rooms.delete(room.code);
}

function getSlotByToken(room: Room, token: unknown): PlayerSlot | null {
  if (typeof token !== 'string' || !token) return null;
  if (room.host.token === token) return room.host;
  if (room.guest && room.guest.token === token) return room.guest;
  return null;
}

function detachSocketFromPreviousRoom(ws: WebSocket): void {
  const meta = socketMetaMap.get(ws);
  if (!meta || !meta.roomCode || !meta.role) return;
  const room = rooms.get(meta.roomCode);
  if (room) {
    const slot = meta.role === 'host' ? room.host : room.guest;
    if (slot && slot.socket === ws) {
      handleSlotDisconnect(room, slot);
    }
  }
  meta.roomCode = null;
  meta.role = null;
}

function handleSlotDisconnect(room: Room, slot: PlayerSlot): void {
  slot.socket = null;
  slot.connected = false;
  room.lastActivityAt = Date.now();

  if (room.phase === 'waiting') {
    // Host disconnected before anyone joined; give a short grace period before cleanup
    slot.graceDeadline = Date.now() + 60_000;
    return;
  }

  if (room.phase === 'playing' && room.gameState && room.gameState.status === 'playing') {
    clearSlotTimers(slot);
    const deadline = Date.now() + RECONNECT_GRACE_MS;
    slot.graceDeadline = deadline;

    broadcastRoomState(room, 'Opponent disconnected. Waiting for reconnection...');

    slot.abandonTimer = setTimeout(() => {
      const currentRoom = rooms.get(room.code);
      if (!currentRoom || currentRoom.phase !== 'playing' || !currentRoom.gameState) return;
      if (slot.connected) return; // Reconnected in time

      const winnerColor = slot.color ? opponentOf(slot.color) : 'black';
      currentRoom.phase = 'ended';
      currentRoom.endedAt = Date.now();
      currentRoom.gameState = {
        ...currentRoom.gameState,
        status: 'ended',
        winner: winnerColor,
        endReason: 'abandonment',
      };
      slot.graceDeadline = null;
      broadcastRoomState(currentRoom, 'Match ended by abandonment.');
    }, RECONNECT_GRACE_MS);
    return;
  }

  if (room.phase === 'ended') {
    broadcastRoomState(room);
  }
}

function handleClientMessage(ws: WebSocket, raw: string): void {
  let msg: ClientToServerMessage;
  try {
    msg = JSON.parse(raw) as ClientToServerMessage;
  } catch {
    sendMsg(ws, { type: 'action_error', code: 'BAD_REQUEST', message: 'Malformed message.' });
    return;
  }

  if (!msg || typeof msg.type !== 'string') {
    sendMsg(ws, { type: 'action_error', code: 'BAD_REQUEST', message: 'Invalid request.' });
    return;
  }

  if (msg.type === 'ping') {
    sendMsg(ws, { type: 'pong' });
    return;
  }

  if (msg.type === 'create_room') {
    detachSocketFromPreviousRoom(ws);
    const code = generateRoomCode();
    const hostToken = crypto.randomUUID();
    const now = Date.now();
    const room: Room = {
      code,
      phase: 'waiting',
      host: {
        role: 'host',
        token: hostToken,
        color: null,
        socket: ws,
        connected: true,
        graceDeadline: null,
        abandonTimer: null,
      },
      guest: null,
      gameState: null,
      stepSeq: 0,
      drawOfferFrom: null,
      rematchVotes: { host: false, guest: false },
      rematchDeclinedBy: null,
      processedRequests: new Set(),
      createdAt: now,
      lastActivityAt: now,
      endedAt: null,
    };

    rooms.set(code, room);
    socketMetaMap.set(ws, { roomCode: code, role: 'host', isAlive: true });

    sendMsg(ws, {
      type: 'room_joined',
      roomCode: code,
      playerToken: hostToken,
      room: buildClientView(room, 'host'),
    });
    return;
  }

  if (msg.type === 'join_room') {
    const code = normalizeRoomCode(msg.roomCode);
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      sendMsg(ws, {
        type: 'action_error',
        code: 'INVALID_CODE',
        message: 'Enter a valid 6-character room code.',
      });
      return;
    }

    const room = rooms.get(code);
    if (!room) {
      sendMsg(ws, {
        type: 'action_error',
        code: 'ROOM_NOT_FOUND',
        message: 'Room not found or has expired.',
      });
      return;
    }

    if (room.guest !== null) {
      sendMsg(ws, {
        type: 'action_error',
        code: 'ROOM_FULL',
        message: 'This room already has two players.',
      });
      return;
    }

    if (room.phase !== 'waiting') {
      sendMsg(ws, {
        type: 'action_error',
        code: 'ROOM_UNAVAILABLE',
        message: 'This room is no longer accepting players.',
      });
      return;
    }

    detachSocketFromPreviousRoom(ws);

    const guestToken = crypto.randomUUID();
    const hostGetsBlack = crypto.randomInt(2) === 0;
    room.host.color = hostGetsBlack ? 'black' : 'red';
    room.guest = {
      role: 'guest',
      token: guestToken,
      color: hostGetsBlack ? 'red' : 'black',
      socket: ws,
      connected: true,
      graceDeadline: null,
      abandonTimer: null,
    };
    room.phase = 'playing';
    room.gameState = createInitialGameState();
    room.stepSeq = 0;
    room.lastActivityAt = Date.now();

    socketMetaMap.set(ws, { roomCode: code, role: 'guest', isAlive: true });

    sendMsg(ws, {
      type: 'room_joined',
      roomCode: code,
      playerToken: guestToken,
      room: buildClientView(room, 'guest'),
    });

    if (room.host.socket) {
      sendMsg(room.host.socket, {
        type: 'room_state',
        room: buildClientView(room, 'host'),
      });
    }
    return;
  }

  if (msg.type === 'reconnect_room') {
    const code = normalizeRoomCode(msg.roomCode);
    const room = rooms.get(code);
    if (!room) {
      sendMsg(ws, {
        type: 'action_error',
        code: 'ROOM_NOT_FOUND',
        message: 'Your previous match has expired.',
      });
      return;
    }

    const slot = getSlotByToken(room, msg.playerToken);
    if (!slot) {
      sendMsg(ws, {
        type: 'action_error',
        code: 'UNAUTHORIZED',
        message: 'Could not verify player session for this room.',
      });
      return;
    }

    clearSlotTimers(slot);
    // Close superseded socket if any
    if (slot.socket && slot.socket !== ws && slot.socket.readyState === WebSocket.OPEN) {
      const oldMeta = socketMetaMap.get(slot.socket);
      if (oldMeta) {
        oldMeta.roomCode = null;
        oldMeta.role = null;
      }
      slot.socket.close(4000, 'Replaced by reconnected session');
    }

    slot.socket = ws;
    slot.connected = true;
    slot.graceDeadline = null;
    room.lastActivityAt = Date.now();

    socketMetaMap.set(ws, { roomCode: code, role: slot.role, isAlive: true });

    sendMsg(ws, {
      type: 'room_joined',
      roomCode: code,
      playerToken: slot.token,
      room: buildClientView(room, slot.role),
    });

    // Notify opponent that player reconnected
    const other = slot.role === 'host' ? room.guest : room.host;
    if (other?.socket) {
      sendMsg(other.socket, {
        type: 'room_state',
        room: buildClientView(room, other.role, 'Opponent reconnected.'),
      });
    }
    return;
  }

  // All remaining actions require valid room + playerToken
  const code = normalizeRoomCode((msg as { roomCode?: string }).roomCode);
  const room = rooms.get(code);
  if (!room) {
    sendMsg(ws, {
      type: 'action_error',
      code: 'ROOM_NOT_FOUND',
      message: 'Room not found or expired.',
    });
    return;
  }

  const slot = getSlotByToken(room, (msg as { playerToken?: string }).playerToken);
  if (!slot) {
    sendMsg(ws, {
      type: 'action_error',
      code: 'UNAUTHORIZED',
      message: 'Unauthorized room action.',
    });
    return;
  }

  room.lastActivityAt = Date.now();

  if (msg.type === 'make_move') {
    if (room.phase !== 'playing' || !room.gameState || room.gameState.status !== 'playing') {
      sendMsg(ws, {
        type: 'action_error',
        code: 'ROOM_UNAVAILABLE',
        message: 'Match is not currently active.',
      });
      return;
    }

    // Idempotent duplicate request check
    if (typeof msg.requestId === 'string' && room.processedRequests.has(msg.requestId)) {
      sendMsg(ws, {
        type: 'room_state',
        room: buildClientView(room, slot.role),
      });
      return;
    }

    if (slot.color !== room.gameState.turn) {
      sendMsg(ws, {
        type: 'action_error',
        code: 'OUT_OF_TURN',
        message: 'It is not your turn.',
      });
      return;
    }

    if (typeof msg.expectedStepSeq === 'number' && msg.expectedStepSeq !== room.stepSeq) {
      sendMsg(ws, {
        type: 'action_error',
        code: 'STALE_STATE',
        message: 'Board updated. Syncing latest state.',
      });
      sendMsg(ws, {
        type: 'room_state',
        room: buildClientView(room, slot.role),
      });
      return;
    }

    if (
      !msg.from ||
      !msg.to ||
      !Number.isInteger(msg.from.r) ||
      !Number.isInteger(msg.from.c) ||
      !Number.isInteger(msg.to.r) ||
      !Number.isInteger(msg.to.c)
    ) {
      sendMsg(ws, {
        type: 'action_error',
        code: 'BAD_REQUEST',
        message: 'Invalid move coordinates.',
      });
      return;
    }

    const result = applyStepMove(room.gameState, msg.from, msg.to);
    if (!result.ok) {
      sendMsg(ws, {
        type: 'action_error',
        code: 'ILLEGAL_MOVE',
        message: result.error,
      });
      return;
    }

    if (typeof msg.requestId === 'string') {
      room.processedRequests.add(msg.requestId);
      if (room.processedRequests.size > 500) {
        const first = room.processedRequests.values().next().value;
        if (first) room.processedRequests.delete(first);
      }
    }

    room.gameState = result.state;
    room.stepSeq++;
    // Clear any pending draw offer once a turn completes
    if (result.turnEnded) {
      room.drawOfferFrom = null;
    }

    if (room.gameState.status === 'ended') {
      room.phase = 'ended';
      room.endedAt = Date.now();
      clearSlotTimers(room.host);
      clearSlotTimers(room.guest);
    }

    broadcastRoomState(room);
    return;
  }

  if (msg.type === 'resign') {
    if (room.phase !== 'playing' || !room.gameState || room.gameState.status !== 'playing') return;
    const winnerColor = slot.color ? opponentOf(slot.color) : 'black';
    room.phase = 'ended';
    room.endedAt = Date.now();
    room.drawOfferFrom = null;
    clearSlotTimers(room.host);
    clearSlotTimers(room.guest);
    room.gameState = {
      ...room.gameState,
      status: 'ended',
      winner: winnerColor,
      endReason: 'resignation',
    };
    broadcastRoomState(room);
    return;
  }

  if (msg.type === 'offer_draw') {
    if (room.phase !== 'playing' || !room.gameState || room.gameState.status !== 'playing') return;
    if (!slot.color) return;
    if (room.drawOfferFrom === slot.color) return; // Already offered
    room.drawOfferFrom = slot.color;
    broadcastRoomState(room);
    return;
  }

  if (msg.type === 'respond_draw') {
    if (room.phase !== 'playing' || !room.gameState || room.gameState.status !== 'playing') return;
    if (!room.drawOfferFrom || room.drawOfferFrom === slot.color) return;

    if (msg.accept) {
      room.phase = 'ended';
      room.endedAt = Date.now();
      room.drawOfferFrom = null;
      clearSlotTimers(room.host);
      clearSlotTimers(room.guest);
      room.gameState = {
        ...room.gameState,
        status: 'ended',
        winner: 'draw',
        endReason: 'draw_agreed',
      };
      broadcastRoomState(room);
    } else {
      room.drawOfferFrom = null;
      broadcastRoomState(room, 'Draw offer declined.');
    }
    return;
  }

  if (msg.type === 'play_again_vote') {
    if (room.phase !== 'ended') return;
    if (room.rematchDeclinedBy) return;

    room.rematchVotes[slot.role] = true;

    if (room.rematchVotes.host && room.rematchVotes.guest && room.guest) {
      // Swap colors fairly for rematch
      const prevHostColor = room.host.color ?? 'black';
      room.host.color = opponentOf(prevHostColor);
      room.guest.color = prevHostColor;

      room.phase = 'playing';
      room.gameState = createInitialGameState();
      room.stepSeq = 0;
      room.drawOfferFrom = null;
      room.rematchVotes = { host: false, guest: false };
      room.rematchDeclinedBy = null;
      room.processedRequests.clear();
      room.endedAt = null;
      broadcastRoomState(room, 'Rematch started! Colors swapped.');
    } else {
      broadcastRoomState(room);
    }
    return;
  }

  if (msg.type === 'decline_rematch') {
    const other = slot.role === 'host' ? room.guest : room.host;
    if (other?.socket) {
      sendMsg(other.socket, {
        type: 'room_closed',
        reason: 'Opponent declined the rematch and left the match.',
      });
    }
    const meta = socketMetaMap.get(ws);
    if (meta) {
      meta.roomCode = null;
      meta.role = null;
    }
    destroyRoom(room);
    return;
  }

  if (msg.type === 'leave_room') {
    const other = slot.role === 'host' ? room.guest : room.host;
    if (room.phase === 'waiting') {
      destroyRoom(room);
    } else if (room.phase === 'playing' && room.gameState && room.gameState.status === 'playing') {
      // Leaving mid-match counts as immediate resignation
      const winnerColor = slot.color ? opponentOf(slot.color) : 'black';
      room.phase = 'ended';
      room.endedAt = Date.now();
      clearSlotTimers(room.host);
      clearSlotTimers(room.guest);
      room.gameState = {
        ...room.gameState,
        status: 'ended',
        winner: winnerColor,
        endReason: 'resignation',
      };
      slot.connected = false;
      slot.socket = null;
      if (other?.socket) {
        sendMsg(other.socket, {
          type: 'room_state',
          room: buildClientView(room, other.role, 'Opponent left the match.'),
        });
      }
    } else {
      if (other?.socket) {
        sendMsg(other.socket, {
          type: 'room_closed',
          reason: 'Opponent left the match.',
        });
      }
      destroyRoom(room);
    }
    const meta = socketMetaMap.get(ws);
    if (meta) {
      meta.roomCode = null;
      meta.role = null;
    }
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    socketMetaMap.set(ws, { roomCode: null, role: null, isAlive: true });

    ws.on('pong', () => {
      const meta = socketMetaMap.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('message', (data) => {
      handleClientMessage(ws, data.toString());
    });

    ws.on('close', () => {
      detachSocketFromPreviousRoom(ws);
    });
  });

  // WebSocket liveness heartbeat
  setInterval(() => {
    wss.clients.forEach((ws) => {
      const meta = socketMetaMap.get(ws);
      if (!meta) return;
      if (!meta.isAlive) {
        ws.terminate();
        return;
      }
      meta.isAlive = false;
      ws.ping();
    });
  }, HEARTBEAT_INTERVAL_MS);

  // Temporary room cleanup sweep
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      const bothDisconnected =
        !room.host.connected && (!room.guest || !room.guest.connected);
      if (bothDisconnected && now - room.lastActivityAt > BOTH_DISCONNECTED_TTL_MS) {
        destroyRoom(room);
        continue;
      }
      if (room.phase === 'waiting' && now - room.lastActivityAt > WAITING_ROOM_TTL_MS) {
        if (room.host.socket) {
          sendMsg(room.host.socket, {
            type: 'room_closed',
            reason: 'Room expired due to inactivity.',
          });
        }
        destroyRoom(room);
        continue;
      }
      if (room.phase === 'ended' && room.endedAt && now - room.endedAt > ENDED_ROOM_TTL_MS) {
        destroyRoom(room);
      }
    }
  }, CLEANUP_INTERVAL_MS);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Checkers server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Checkers server:', err);
  process.exit(1);
});
