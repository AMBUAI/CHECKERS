import assert from 'node:assert/strict';
import { ChildProcess, spawn } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import { ClientToServerMessage, ServerToClientMessage } from '../shared/multiplayerTypes';

const TSX_BIN = path.resolve(process.cwd(), 'node_modules/.bin/tsx');

class TestClient {
  ws: WebSocket;
  queue: ServerToClientMessage[] = [];
  waiters: ((msg: ServerToClientMessage) => void)[] = [];

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as ServerToClientMessage;
      const waiter = this.waiters.shift();
      if (waiter) {
        waiter(msg);
      } else {
        this.queue.push(msg);
      }
    });
  }

  static async connect(port: number): Promise<TestClient> {
    const wsUrl = `ws://127.0.0.1:${port}/ws`;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      ws.once('open', () => resolve(new TestClient(ws)));
      ws.once('error', reject);
    });
  }

  send(msg: ClientToServerMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  async nextMessage(timeoutMs = 3000): Promise<ServerToClientMessage> {
    if (this.queue.length > 0) {
      return this.queue.shift()!;
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for WS message')), timeoutMs);
      this.waiters.push((msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    });
  }

  close(): void {
    this.ws.terminate();
  }
}

async function startTestServer(port: number, graceMs = 30000): Promise<ChildProcess> {
  const proc = spawn(TSX_BIN, ['server.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      RECONNECT_GRACE_MS: String(graceMs),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server startup timeout')), 8000);
    proc.stdout?.on('data', (chunk) => {
      if (chunk.toString().includes('listening')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited prematurely with code ${code}`));
    });
  });

  return proc;
}

async function stopServer(proc: ChildProcess): Promise<void> {
  proc.stdout?.destroy();
  proc.stderr?.destroy();
  proc.kill('SIGKILL');
  await new Promise<void>((resolve) => {
    if (proc.killed || proc.exitCode !== null) return resolve();
    proc.once('exit', () => resolve());
  });
}

test('full multiplayer lifecycle: create, invalid/full join, moves, idempotency, reconnect, resign, rematch', async () => {
  const port = 3098;
  const serverProc = await startTestServer(port);
  const clients: TestClient[] = [];

  try {
    const host = await TestClient.connect(port);
    const guest = await TestClient.connect(port);
    const outsider = await TestClient.connect(port);
    clients.push(host, guest, outsider);

    host.send({ type: 'create_room' });
    const hostJoined = await host.nextMessage();
    assert.equal(hostJoined.type, 'room_joined');
    if (hostJoined.type !== 'room_joined') return;
    assert.match(hostJoined.roomCode, /^[A-Z0-9]{6}$/);
    const roomCode = hostJoined.roomCode;
    const hostToken = hostJoined.playerToken;

    outsider.send({ type: 'join_room', roomCode: 'BAD' });
    const invalidRes = await outsider.nextMessage();
    assert.equal(invalidRes.type, 'action_error');
    if (invalidRes.type === 'action_error') assert.equal(invalidRes.code, 'INVALID_CODE');

    outsider.send({ type: 'join_room', roomCode: 'ZZZZZZ' });
    const notFoundRes = await outsider.nextMessage();
    assert.equal(notFoundRes.type, 'action_error');
    if (notFoundRes.type === 'action_error') assert.equal(notFoundRes.code, 'ROOM_NOT_FOUND');

    guest.send({ type: 'join_room', roomCode });
    const guestJoined = await guest.nextMessage();
    const hostStarted = await host.nextMessage();
    assert.equal(guestJoined.type, 'room_joined');
    assert.equal(hostStarted.type, 'room_state');
    if (guestJoined.type !== 'room_joined' || hostStarted.type !== 'room_state') return;

    const guestToken = guestJoined.playerToken;
    assert.equal(hostStarted.room.phase, 'playing');
    assert.equal(guestJoined.room.phase, 'playing');
    assert.notEqual(hostStarted.room.myColor, guestJoined.room.myColor);

    outsider.send({ type: 'join_room', roomCode });
    const fullRes = await outsider.nextMessage();
    assert.equal(fullRes.type, 'action_error');
    if (fullRes.type === 'action_error') assert.equal(fullRes.code, 'ROOM_FULL');

    const blackClient = hostStarted.room.myColor === 'black' ? host : guest;
    const blackToken = hostStarted.room.myColor === 'black' ? hostToken : guestToken;
    const redClient = hostStarted.room.myColor === 'red' ? host : guest;
    const redToken = hostStarted.room.myColor === 'red' ? hostToken : guestToken;

    redClient.send({
      type: 'make_move',
      roomCode,
      playerToken: redToken,
      from: { r: 5, c: 0 },
      to: { r: 4, c: 1 },
      requestId: 'req-out-of-turn',
      expectedStepSeq: 0,
    });
    const outOfTurnErr = await redClient.nextMessage();
    assert.equal(outOfTurnErr.type, 'action_error');
    if (outOfTurnErr.type === 'action_error') assert.equal(outOfTurnErr.code, 'OUT_OF_TURN');

    blackClient.send({
      type: 'make_move',
      roomCode,
      playerToken: blackToken,
      from: { r: 2, c: 1 },
      to: { r: 4, c: 3 },
      requestId: 'req-illegal',
      expectedStepSeq: 0,
    });
    const illegalErr = await blackClient.nextMessage();
    assert.equal(illegalErr.type, 'action_error');
    if (illegalErr.type === 'action_error') assert.equal(illegalErr.code, 'ILLEGAL_MOVE');

    blackClient.send({
      type: 'make_move',
      roomCode,
      playerToken: blackToken,
      from: { r: 2, c: 1 },
      to: { r: 3, c: 2 },
      requestId: 'req-move-1',
      expectedStepSeq: 0,
    });
    const blackAfter = await blackClient.nextMessage();
    const redAfter = await redClient.nextMessage();
    assert.equal(blackAfter.type, 'room_state');
    assert.equal(redAfter.type, 'room_state');
    if (blackAfter.type === 'room_state' && redAfter.type === 'room_state') {
      assert.equal(blackAfter.room.stepSeq, 1);
      assert.equal(redAfter.room.stepSeq, 1);
      assert.equal(redAfter.room.gameState?.turn, 'red');
    }

    blackClient.send({
      type: 'make_move',
      roomCode,
      playerToken: blackToken,
      from: { r: 2, c: 1 },
      to: { r: 3, c: 2 },
      requestId: 'req-move-1',
      expectedStepSeq: 0,
    });
    const dupAck = await blackClient.nextMessage();
    assert.equal(dupAck.type, 'room_state');
    if (dupAck.type === 'room_state') assert.equal(dupAck.room.stepSeq, 1);

    redClient.close();
    const discNotice = await blackClient.nextMessage();
    assert.equal(discNotice.type, 'room_state');
    if (discNotice.type === 'room_state') {
      assert.equal(discNotice.room.opponent.connected, false);
      assert.ok(discNotice.room.opponent.graceDeadline !== null);
    }

    const redReconnected = await TestClient.connect(port);
    clients.push(redReconnected);
    redReconnected.send({ type: 'reconnect_room', roomCode, playerToken: redToken });
    const reconnectedJoin = await redReconnected.nextMessage();
    const blackReconnNotice = await blackClient.nextMessage();
    assert.equal(reconnectedJoin.type, 'room_joined');
    assert.equal(blackReconnNotice.type, 'room_state');
    if (reconnectedJoin.type === 'room_joined') {
      assert.equal(reconnectedJoin.room.stepSeq, 1);
      assert.equal(reconnectedJoin.room.gameState?.turn, 'red');
      assert.ok(reconnectedJoin.room.gameState?.board[3][2]);
    }

    redReconnected.send({ type: 'resign', roomCode, playerToken: redToken });
    const blackWin = await blackClient.nextMessage();
    const redLoss = await redReconnected.nextMessage();
    assert.equal(blackWin.type, 'room_state');
    assert.equal(redLoss.type, 'room_state');
    if (blackWin.type === 'room_state') {
      assert.equal(blackWin.room.phase, 'ended');
      assert.equal(blackWin.room.gameState?.winner, 'black');
      assert.equal(blackWin.room.gameState?.endReason, 'resignation');
    }

    blackClient.send({ type: 'play_again_vote', roomCode, playerToken: blackToken });
    const bVote = await blackClient.nextMessage();
    const rSeeVote = await redReconnected.nextMessage();
    assert.equal(bVote.type, 'room_state');
    assert.equal(rSeeVote.type, 'room_state');
    if (bVote.type === 'room_state') assert.equal(bVote.room.phase, 'ended');

    redReconnected.send({ type: 'play_again_vote', roomCode, playerToken: redToken });
    const bRematch = await blackClient.nextMessage();
    const rRematch = await redReconnected.nextMessage();
    assert.equal(bRematch.type, 'room_state');
    assert.equal(rRematch.type, 'room_state');
    if (bRematch.type === 'room_state' && rRematch.type === 'room_state') {
      assert.equal(bRematch.room.phase, 'playing');
      assert.equal(bRematch.room.myColor, 'red');
      assert.equal(rRematch.room.myColor, 'black');
      assert.equal(bRematch.room.stepSeq, 0);
    }
  } finally {
    for (const c of clients) c.close();
    await stopServer(serverProc);
  }
});

test('declares disconnected player loser by abandonment after grace period expires', async () => {
  const port = 3097;
  const serverProc = await startTestServer(port, 350);
  const clients: TestClient[] = [];

  try {
    const host = await TestClient.connect(port);
    const guest = await TestClient.connect(port);
    clients.push(host, guest);

    host.send({ type: 'create_room' });
    const joined = await host.nextMessage();
    assert.equal(joined.type, 'room_joined');
    if (joined.type !== 'room_joined') return;

    guest.send({ type: 'join_room', roomCode: joined.roomCode });
    const guestStart = await guest.nextMessage();
    const hostStart = await host.nextMessage();
    assert.equal(guestStart.type, 'room_joined');
    assert.equal(hostStart.type, 'room_state');
    if (hostStart.type !== 'room_state') return;

    // Guest disconnects and does not return within 350ms grace period
    guest.close();
    const discMsg = await host.nextMessage();
    assert.equal(discMsg.type, 'room_state');

    const abandonMsg = await host.nextMessage(2000);
    assert.equal(abandonMsg.type, 'room_state');
    if (abandonMsg.type === 'room_state') {
      assert.equal(abandonMsg.room.phase, 'ended');
      assert.equal(abandonMsg.room.gameState?.winner, hostStart.room.myColor);
      assert.equal(abandonMsg.room.gameState?.endReason, 'abandonment');
    }
  } finally {
    for (const c of clients) c.close();
    await stopServer(serverProc);
  }
});
