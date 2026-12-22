// Each WebSocket message contains one complete v1 frame. All integers are big endian.
export const collaborationPath = "/api/v1/collaboration";
export const collaborationProtocol = "syncharbor.collaboration.v1";
export const limits = {
  frame: 512 * 1024,
  update: 256 * 1024,
  state: 480 * 1024,
  vector: 16 * 1024,
  pending: 256 * 1024,
  connections: 48,
  perAccount: 4,
  rooms: 24,
  queue: 32,
  outbound: 1024 * 1024,
  idleRoomMs: 120_000,
  heartbeatMs: 10_000,
  repairAttempts: 8,
} as const;
export const message = {
  join: 1,
  joined: 2,
  state: 3,
  update: 4,
  vector: 5,
  repair: 6,
  needBase: 7,
  error: 8,
} as const;
export type Join = {
  workspaceId: string;
  documentId: string;
  generation: number;
  grantRevision: number;
  sessionId: string;
  epoch: string | null;
};
export type Joined = { epoch: string; writable: boolean };
export function frame(type: number, payload: Uint8Array = new Uint8Array(0)) {
  if (payload.byteLength + 2 > limits.frame) throw Error("frame limit");
  const bytes = new Uint8Array(payload.byteLength + 2);
  bytes.set([1, type]);
  bytes.set(payload, 2);
  return bytes;
}
export function parseFrame(bytes: Uint8Array) {
  if (bytes.length < 2 || bytes.length > limits.frame || bytes[0] !== 1)
    throw Error("invalid frame");
  return { type: bytes[1]!, payload: bytes.subarray(2) };
}
export function jsonFrame(type: number, data: unknown) {
  return frame(type, new TextEncoder().encode(JSON.stringify(data)));
}
export function parseJson(bytes: Uint8Array): unknown {
  if (bytes.length > 1024) throw Error("invalid metadata");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
export function stateFrame(vector: Uint8Array, update: Uint8Array) {
  if (vector.length > limits.vector || update.length > limits.state)
    throw Error("state limit");
  const payload = new Uint8Array(4 + vector.length + update.length);
  new DataView(payload.buffer).setUint32(0, vector.length);
  payload.set(vector, 4);
  payload.set(update, 4 + vector.length);
  return frame(message.state, payload);
}
export function parseState(payload: Uint8Array) {
  if (payload.length < 4) throw Error("invalid state");
  const length = new DataView(
    payload.buffer,
    payload.byteOffset,
    payload.byteLength,
  ).getUint32(0);
  if (
    length > limits.vector ||
    length + 4 >= payload.length ||
    payload.length - length - 4 > limits.state
  )
    throw Error("invalid state");
  return {
    vector: payload.subarray(4, 4 + length),
    update: payload.subarray(4 + length),
  };
}
