import { GameState, Player, Position } from './checkersEngine';

export type RoomPhase = 'waiting' | 'playing' | 'ended';
export type PlayerRole = 'host' | 'guest';

export interface OpponentStatus {
  present: boolean;
  connected: boolean;
  graceDeadline: number | null;
}

export interface ClientRoomView {
  roomCode: string;
  phase: RoomPhase;
  myRole: PlayerRole;
  myColor: Player | null;
  opponent: OpponentStatus;
  gameState: GameState | null;
  stepSeq: number;
  drawOfferFrom: Player | null;
  rematch: {
    myVote: boolean;
    opponentVote: boolean;
    opponentDeclined: boolean;
  };
  notice: string | null;
}

export type ClientToServerMessage =
  | { type: 'create_room' }
  | { type: 'join_room'; roomCode: string }
  | { type: 'reconnect_room'; roomCode: string; playerToken: string }
  | {
      type: 'make_move';
      roomCode: string;
      playerToken: string;
      from: Position;
      to: Position;
      requestId: string;
      expectedStepSeq: number;
    }
  | { type: 'resign'; roomCode: string; playerToken: string }
  | { type: 'offer_draw'; roomCode: string; playerToken: string }
  | { type: 'respond_draw'; roomCode: string; playerToken: string; accept: boolean }
  | { type: 'play_again_vote'; roomCode: string; playerToken: string }
  | { type: 'decline_rematch'; roomCode: string; playerToken: string }
  | { type: 'leave_room'; roomCode: string; playerToken: string }
  | { type: 'ping' };

export type ServerToClientMessage =
  | {
      type: 'room_joined';
      roomCode: string;
      playerToken: string;
      room: ClientRoomView;
    }
  | {
      type: 'room_state';
      room: ClientRoomView;
    }
  | {
      type: 'action_error';
      code:
        | 'INVALID_CODE'
        | 'ROOM_NOT_FOUND'
        | 'ROOM_FULL'
        | 'ROOM_UNAVAILABLE'
        | 'UNAUTHORIZED'
        | 'OUT_OF_TURN'
        | 'ILLEGAL_MOVE'
        | 'STALE_STATE'
        | 'BAD_REQUEST';
      message: string;
    }
  | {
      type: 'room_closed';
      reason: string;
    }
  | { type: 'pong' };
