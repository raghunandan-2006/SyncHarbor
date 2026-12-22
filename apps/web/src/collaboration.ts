import * as Y from "yjs";
import {
  collaborationPath,
  collaborationProtocol,
  frame,
  jsonFrame,
  limits,
  message,
  parseFrame,
  parseJson,
  parseState,
  type Join,
  type Joined,
} from "@syncharbor/contracts/collaboration";
import { bodyField } from "@syncharbor/editor";

export type CollaborationStatus =
  | "Connecting"
  | "Connected"
  | "Synchronizing temporary state"
  | "Temporary collaboration active"
  | "Disconnected"
  | "Reconnecting"
  | "Access revoked"
  | "Temporary state lost or unavailable";
export const remoteOrigin = Symbol("collaboration remote");

export class CollaborationProvider {
  readonly doc = new Y.Doc();
  private socket: WebSocket | undefined;
  private epoch: string | null = null;
  private status: CollaborationStatus = "Connecting";
  private retries = 0;
  private stopped = false;
  private writable = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private repairCount = 0;
  constructor(
    private readonly scope: Omit<Join, "epoch">,
    private readonly changed: (
      status: CollaborationStatus,
      writable: boolean,
    ) => void,
    private readonly localChange: () => void,
  ) {
    this.doc.getXmlFragment(bodyField);
    this.doc.on("update", this.update);
    this.connect();
  }
  private report(status: CollaborationStatus) {
    this.status = status;
    this.changed(
      status,
      status === "Temporary collaboration active" && this.writable,
    );
  }
  private send(type: number, bytes: Uint8Array) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    if (
      bytes.length > limits.update ||
      this.socket.bufferedAmount + bytes.length > limits.outbound
    ) {
      this.fail("Temporary state lost or unavailable");
      return;
    }
    this.socket.send(frame(type, bytes));
  }
  private update = (bytes: Uint8Array, origin: unknown) => {
    if (origin === remoteOrigin || this.stopped || !this.writable) return;
    this.localChange();
    if (this.status !== "Temporary collaboration active") return;
    this.repairCount = 0;
    this.send(message.update, bytes);
  };
  private connect() {
    if (this.stopped) return;
    this.releaseSocket();
    this.report(this.retries ? "Reconnecting" : "Connecting");
    const url = new URL(collaborationPath, location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url, collaborationProtocol);
    this.socket = socket;
    socket.binaryType = "arraybuffer";
    let joined = false;
    const current = () => !this.stopped && this.socket === socket;
    this.timeout = setTimeout(() => {
      if (current()) socket.close();
    }, 8000);
    socket.onopen = () => {
      if (!current()) return;
      this.report("Connected");
      socket.send(
        jsonFrame(message.join, { ...this.scope, epoch: this.epoch }),
      );
    };
    socket.onmessage = (event) => {
      if (!current()) return;
      try {
        if (!(event.data instanceof ArrayBuffer)) throw Error("invalid frame");
        const { type, payload } = parseFrame(new Uint8Array(event.data));
        if (type === message.joined && !joined) {
          const data = parseJson(payload) as Joined;
          if (
            !data ||
            typeof data.epoch !== "string" ||
            typeof data.writable !== "boolean" ||
            (this.epoch && this.epoch !== data.epoch)
          )
            throw Error("invalid join");
          this.epoch = data.epoch;
          this.writable = data.writable;
          joined = true;
          this.report("Synchronizing temporary state");
          return;
        }
        if (!joined) throw Error("join required");
        if (type === message.needBase && this.writable) {
          this.repair(payload);
          return;
        }
        if (type !== message.state) throw Error("unsupported frame");
        const { vector, update } = parseState(payload);
        Y.applyUpdate(this.doc, update, remoteOrigin);
        if (this.doc.store.pendingStructs || this.doc.store.pendingDs) {
          if (++this.repairCount > limits.repairAttempts)
            return this.fail("Temporary state lost or unavailable");
          this.report("Synchronizing temporary state");
          this.send(message.vector, Y.encodeStateVector(this.doc));
          return;
        }
        if (this.writable) {
          const serverVector = Y.decodeStateVector(vector);
          const localVector = Y.decodeStateVector(
            Y.encodeStateVector(this.doc),
          );
          const sameClocks =
            serverVector.size === localVector.size &&
            [...localVector].every(
              ([id, clock]) => serverVector.get(id) === clock,
            );
          const sameDeletes = Y.equalDeleteSets(
            Y.decodeUpdate(update).ds,
            Y.snapshot(this.doc).ds,
          );
          if (!sameClocks || !sameDeletes) this.repair(vector);
          else this.repairCount = 0;
        }
        if (this.stopped) return;
        clearTimeout(this.timeout);
        this.retries = 0;
        this.report("Temporary collaboration active");
      } catch {
        this.fail("Temporary state lost or unavailable");
      }
    };
    socket.onclose = (event) => {
      if (!current()) return;
      clearTimeout(this.timeout);
      if (event.code === 4403) return this.fail("Access revoked");
      if ([4400, 4409].includes(event.code))
        return this.fail("Temporary state lost or unavailable");
      this.report("Disconnected");
      if (++this.retries > 6) return;
      this.timer = setTimeout(
        () => this.connect(),
        250 + Math.random() * Math.min(15000, 500 * 2 ** this.retries),
      );
    };
  }
  private repair(vector: Uint8Array) {
    if (++this.repairCount > limits.repairAttempts)
      return this.fail("Temporary state lost or unavailable");
    this.send(message.repair, Y.encodeStateAsUpdate(this.doc, vector));
  }
  reconnect() {
    if (this.stopped || this.status !== "Disconnected") return;
    clearTimeout(this.timer);
    this.retries = 1;
    this.connect();
  }
  private fail(status: CollaborationStatus) {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.timeout);
    this.releaseSocket();
    this.report(status);
  }
  destroy() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.timeout);
    this.releaseSocket();
    this.doc.off("update", this.update);
    this.doc.destroy();
  }
  private releaseSocket() {
    const socket = this.socket;
    this.socket = undefined;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    socket.close();
  }
}
