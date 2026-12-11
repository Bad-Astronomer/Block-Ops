import type { MoveInput } from './movement.ts';
import type { BodyState } from './physics/PlayerBody.ts';

/**
 * Network protocol (Colyseus messages, msgpack-encoded). Hot-path messages use
 * compact arrays instead of objects to keep packets small.
 *
 * Client → server
 *   'in'   InputCmd                         every tick (60 Hz)
 *   'shot' ShotMsg                          visual-only in M2 (damage arrives in M3)
 *   'ping' number (client timestamp)
 * Server → client
 *   'welcome' WelcomeMsg                    once after joining
 *   'roster'  RosterEntry[]                 on join/leave/rename
 *   'snap'    SnapshotMsg                   30 Hz, everyone's transforms
 *   'ack'     AckMsg                        30 Hz, only to the owner: authoritative state for reconciliation
 *   'shot'    [shooterId, ...ShotMsg]       relayed to the other players
 *   'pong'    number (echo)
 */

export const ROOM_MATCH = 'match';
export const ROOM_LOBBY = 'lobby';
export const DEFAULT_PORT = 2567;
export const SNAPSHOT_EVERY_TICKS = 2; // 60 Hz sim → 30 Hz snapshots
export const MAX_PLAYERS = 16;

/** Input button bits. */
export const BTN = {
  FWD: 1,
  BACK: 2,
  LEFT: 4,
  RIGHT: 8,
  JUMP: 16,
  JUMP_PRESSED: 32,
  CROUCH: 64,
  SPRINT: 128,
  ADS: 256,
  FIRE: 512,
} as const;

/** [seq, buttons, yaw, pitch] */
export type InputCmd = [number, number, number, number];

export function encodeInput(seq: number, m: MoveInput, jumpPressed: boolean, fire: boolean, pitch: number): InputCmd {
  let b = 0;
  if (m.forward > 0) b |= BTN.FWD;
  if (m.forward < 0) b |= BTN.BACK;
  if (m.right < 0) b |= BTN.LEFT;
  if (m.right > 0) b |= BTN.RIGHT;
  if (m.jump) b |= BTN.JUMP;
  if (jumpPressed) b |= BTN.JUMP_PRESSED;
  if (m.crouch) b |= BTN.CROUCH;
  if (m.sprint) b |= BTN.SPRINT;
  if (m.ads) b |= BTN.ADS;
  if (fire) b |= BTN.FIRE;
  return [seq, b, m.yaw, pitch];
}

export function decodeInput(cmd: InputCmd): { seq: number; move: MoveInput; jumpPressed: boolean; fire: boolean; pitch: number } {
  const [seq, b, yaw, pitch] = cmd;
  return {
    seq,
    move: {
      forward: (b & BTN.FWD ? 1 : 0) - (b & BTN.BACK ? 1 : 0),
      right: (b & BTN.RIGHT ? 1 : 0) - (b & BTN.LEFT ? 1 : 0),
      jump: (b & BTN.JUMP) !== 0,
      crouch: (b & BTN.CROUCH) !== 0,
      sprint: (b & BTN.SPRINT) !== 0,
      ads: (b & BTN.ADS) !== 0,
      yaw,
    },
    jumpPressed: (b & BTN.JUMP_PRESSED) !== 0,
    fire: (b & BTN.FIRE) !== 0,
    pitch,
  };
}

export function isValidInput(cmd: unknown): cmd is InputCmd {
  return (
    Array.isArray(cmd) &&
    cmd.length === 4 &&
    Number.isInteger(cmd[0]) &&
    Number.isInteger(cmd[1]) &&
    Number.isFinite(cmd[2]) &&
    Number.isFinite(cmd[3])
  );
}

/** Remote-visible flag bits in snapshots. */
export const PF = {
  CROUCHED: 1,
  GROUNDED: 2,
  SLIDING: 4,
  SPRINTING: 8,
  ADS: 16,
} as const;

/** [id, x, y, z, yaw, pitch, flags, horizontalSpeed] */
export type SnapPlayer = [number, number, number, number, number, number, number, number];
/** [serverTick, players] */
export type SnapshotMsg = [number, SnapPlayer[]];

/** [lastProcessedSeq, state] */
export type AckMsg = [number, BodyState];

export interface WelcomeMsg {
  id: number;
  tick: number;
  roomName: string;
  spawn: { x: number; y: number; z: number; yaw: number };
}

export interface RosterEntry {
  id: number;
  name: string;
  color: number;
}

/** [ox, oy, oz, ex, ey, ez, nx, ny, nz] — normal is 0,0,0 when the shot hit nothing. */
export type ShotMsg = [number, number, number, number, number, number, number, number, number];

export interface CreateRoomOptions {
  roomName: string;
  maxPlayers: number;
  playerName: string;
}

export interface JoinRoomOptions {
  playerName: string;
}

export interface RoomMetadata {
  roomName: string;
  map: string;
}

/** Player colours handed out in join order (blocky, readable, distinct). */
export const PLAYER_COLORS = [
  0xe8553e, 0x3e8ee8, 0x4cbf5a, 0xf0c24b, 0xa05be0, 0x2ec4c4, 0xf08a3c, 0xe85aa8,
  0x8fbf3a, 0x5a6be8, 0xc4a484, 0x3cf0a0, 0xe83e6b, 0x6be8e8, 0xb0b0b0, 0x8b5a2b,
];

export function sanitizeName(raw: unknown, fallback = 'Player'): string {
  const s = typeof raw === 'string' ? raw.replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16) : '';
  return s || fallback;
}
