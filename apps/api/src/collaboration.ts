import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { randomUUID } from "node:crypto";
import { isUUID } from "class-validator";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import * as Y from "yjs";
import { schemaVersion } from "@syncharbor/editor";
import {
  collaborationPath,
  collaborationProtocol,
  frame,
  jsonFrame,
  limits,
  message,
  parseFrame,
  parseJson,
  stateFrame,
  type Join,
} from "@syncharbor/contracts/collaboration";
import { Database } from "./database.js";
import {
  authenticate,
  authorize,
  idle,
  origin,
  verifySession,
  type Principal,
} from "./security.js";
import {
  workspaceFence,
  workspaceGrant,
  permittedGrant,
} from "./workspace-access.js";
import { prepareCandidate, seedRoom } from "./collaboration-content.js";

type Room = { epoch: string; doc: Y.Doc; peers: Set<Peer>; idleSince: number };
type Peer = {
  socket: WebSocket;
  principal: Principal;
  scope: Join | null;
  room: Room | null;
  writable: boolean;
  vector: Uint8Array | undefined;
  pending: Uint8Array[];
  attempts: number;
  queue: Promise<void>;
  queued: number;
  queuedBytes: number;
  deliveryQueued: boolean;
  window: number;
  hits: number;
  alive: boolean;
  deadline: number;
};
class CollaborationError extends Error {
  constructor(
    readonly code: number,
    readonly category: string,
  ) {
    super(category);
  }
}
const denied = () => new CollaborationError(4403, "access_revoked");
const invalid = () => new CollaborationError(4400, "protocol_rejected");
const overloaded = () => new CollaborationError(4429, "resource_limit");
const logWindows = new Map<string, { start: number; count: number }>();
function log(event: string, category?: string) {
  const key = event + (category ?? "");
  const now = performance.now();
  let window = logWindows.get(key);
  if (!window || now - window.start >= 1000) {
    window = { start: now, count: 0 };
    logWindows.set(key, window);
  }
  if (++window.count <= 10)
    console.info(JSON.stringify({ event, ...(category ? { category } : {}) }));
}
function parseJoin(payload: Uint8Array): Join {
  const v = parseJson(payload) as Join;
  if (
    !v ||
    Object.keys(v).length !== 6 ||
    ![v.workspaceId, v.documentId, v.sessionId].every(
      (id) => typeof id === "string" && isUUID(id) && id === id.toLowerCase(),
    ) ||
    ![v.generation, v.grantRevision].every(
      (n) => Number.isSafeInteger(n) && n > 0 && n <= 2147483647,
    ) ||
    !(v.epoch === null || (typeof v.epoch === "string" && isUUID(v.epoch)))
  )
    throw invalid();
  return v;
}

@Injectable()
export class Collaboration implements OnModuleDestroy {
  private readonly sockets = new WebSocketServer({
    noServer: true,
    maxPayload: limits.frame,
    perMessageDeflate: false,
  });
  private readonly peers = new Set<Peer>();
  private readonly rooms = new Map<string, Room>();
  private readonly handshakes = new Set<Duplex>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private server: Server | undefined;
  private stopped = false;
  private checking = false;
  private invalidated = false;
  private handshakeWindow = 0;
  private handshakeHits = 0;
  constructor(private readonly database: Database) {}

  attach(server: Server) {
    this.server = server;
    server.on("upgrade", this.upgrade);
    this.timer = setInterval(() => this.tick(), limits.heartbeatMs);
    this.timer.unref();
  }
  private upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const refuse = (status: number) => {
      if (!socket.destroyed)
        socket.end(
          `HTTP/1.1 ${status} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
        );
      log("collaboration_handshake_rejected", String(status));
    };
    if (
      this.stopped ||
      req.url !== collaborationPath ||
      req.method !== "GET" ||
      req.headers.origin !== origin ||
      req.headers["sec-websocket-protocol"] !== collaborationProtocol ||
      req.headers["sec-websocket-version"] !== "13"
    )
      return refuse(403);
    // The API listens on loopback. A production HTTPS origin requires TLS at
    // the trusted local reverse proxy, which must overwrite forwarded proto.
    if (
      origin.startsWith("https:") &&
      !("encrypted" in req.socket && req.socket.encrypted) &&
      !(
        req.socket.remoteAddress === "127.0.0.1" &&
        req.headers["x-forwarded-proto"] === "https"
      )
    )
      return refuse(403);
    if (
      this.handshakes.size >= 8 ||
      this.sockets.clients.size + this.handshakes.size >= limits.connections ||
      head.length > limits.frame
    )
      return refuse(429);
    const now = performance.now();
    if (now - this.handshakeWindow >= 1000) {
      this.handshakeWindow = now;
      this.handshakeHits = 0;
    }
    if (++this.handshakeHits > 32) return refuse(429);
    this.handshakes.add(socket);
    socket.pause();
    const timeout = setTimeout(() => socket.destroy(), 3000);
    const onError = () => socket.destroy();
    socket.on("error", onError);
    void authenticate(this.database, req)
      .then(({ id, accountId }) => {
        if (this.stopped || socket.destroyed) return;
        if (
          [...this.peers].filter((p) => p.principal.accountId === accountId)
            .length >= limits.perAccount
        )
          return refuse(429);
        this.sockets.handleUpgrade(req, socket, head, (ws) =>
          this.connect(ws, { id, accountId }),
        );
        socket.resume();
      })
      .catch(() => refuse(401))
      .finally(() => {
        clearTimeout(timeout);
        this.handshakes.delete(socket);
        socket.off("error", onError);
      });
  };

  private connect(socket: WebSocket, principal: Principal) {
    const peer: Peer = {
      socket,
      principal,
      scope: null,
      room: null,
      writable: false,
      vector: undefined,
      pending: [],
      attempts: 0,
      queue: Promise.resolve(),
      queued: 0,
      queuedBytes: 0,
      deliveryQueued: false,
      window: performance.now(),
      hits: 0,
      alive: true,
      deadline: Date.now() + 5000,
    };
    this.peers.add(peer);
    socket.on("pong", () => {
      peer.alive = true;
    });
    socket.on("error", () => this.disconnect(peer));
    socket.on("close", () => this.disconnect(peer));
    socket.on("message", (raw: RawData, binary) => {
      if (!binary || !Buffer.isBuffer(raw)) return this.close(peer, invalid());
      const now = performance.now();
      if (now - peer.window >= 1000) {
        peer.window = now;
        peer.hits = 0;
      }
      if (++peer.hits > 80) return this.close(peer, overloaded());
      this.enqueue(peer, () => this.receive(peer, raw), raw.length);
    });
    log("collaboration_connected");
  }
  private disconnect(peer: Peer) {
    if (!this.peers.delete(peer)) return;
    if (peer.room) {
      peer.room.peers.delete(peer);
      if (!peer.room.peers.size) peer.room.idleSince = Date.now();
    }
    peer.pending = [];
    peer.room = null;
    log("collaboration_disconnected");
  }
  private close(peer: Peer, error: CollaborationError) {
    if (!this.peers.has(peer)) return;
    log("collaboration_closed", error.category);
    this.disconnect(peer);
    if (peer.socket.bufferedAmount > limits.outbound || error.code === 4429)
      peer.socket.terminate();
    else {
      peer.socket.close(error.code, error.category);
      const timer = setTimeout(() => peer.socket.terminate(), 250);
      timer.unref();
      peer.socket.once("close", () => clearTimeout(timer));
    }
  }
  private enqueue(peer: Peer, work: () => Promise<void>, bytes = 0) {
    if (!this.peers.has(peer)) return;
    if (
      peer.queued >= limits.queue ||
      peer.queuedBytes + bytes > limits.outbound
    )
      return this.close(peer, overloaded());
    peer.queued++;
    peer.queuedBytes += bytes;
    peer.queue = peer.queue
      .then(async () => {
        if (this.peers.has(peer)) await work();
      })
      .catch((error: unknown) => {
        this.close(
          peer,
          error instanceof CollaborationError
            ? error
            : new CollaborationError(1011, "unavailable"),
        );
      })
      .finally(() => {
        peer.queued--;
        peer.queuedBytes -= bytes;
      });
  }
  private send(peer: Peer, bytes: Uint8Array) {
    if (!this.peers.has(peer) || peer.socket.readyState !== WebSocket.OPEN)
      return;
    if (peer.socket.bufferedAmount + bytes.length > limits.outbound) {
      this.close(peer, new CollaborationError(4429, "slow_consumer"));
      return;
    }
    peer.socket.send(bytes, { binary: true }, (error) => {
      if (error) {
        peer.socket.terminate();
        this.disconnect(peer);
      }
    });
  }

  // All room integration and protected sends occur synchronously while the
  // existing account and workspace fences are held. No socket I/O is awaited.
  private async authorized(
    peer: Peer,
    edit: boolean,
    work: (writable: boolean) => void,
  ) {
    const scope = peer.scope!;
    try {
      await this.database.client.$transaction(async (tx) => {
        const session = await verifySession(tx, peer.principal);
        await workspaceFence(tx, scope.workspaceId, peer.principal.accountId);
        const grant = permittedGrant(
          await workspaceGrant(tx, scope.workspaceId, peer.principal.accountId),
          edit ? "edit" : "read",
        );
        if (
          grant.revision !== scope.grantRevision ||
          scope.sessionId !== peer.principal.id
        )
          throw denied();
        const doc = await tx.document.findFirst({
          where: {
            id: scope.documentId,
            workspaceId: scope.workspaceId,
            archivedAt: null,
            generation: scope.generation,
          },
          select: {
            currentGeneration: {
              select: {
                baseline: true,
                headSequence: true,
                schemaVersion: true,
              },
            },
          },
        });
        if (
          !doc ||
          doc.currentGeneration.baseline !== "empty" ||
          doc.currentGeneration.headSequence !== 0n ||
          doc.currentGeneration.schemaVersion !== schemaVersion
        )
          throw denied();
        if (
          session.expiresAt.getTime() <= Date.now() ||
          session.activeAt.getTime() + idle <= Date.now()
        )
          throw denied();
        if (edit) await authorize(tx, peer.principal);
        if (this.peers.has(peer) && peer.socket.readyState === WebSocket.OPEN)
          work(grant.role !== "viewer");
      });
    } catch (error) {
      if (error instanceof CollaborationError) throw error;
      if (error && typeof error === "object" && "getStatus" in error)
        throw denied();
      throw error;
    }
  }
  private sendState(peer: Peer) {
    const doc = peer.room!.doc;
    const vector = Y.encodeStateVector(doc);
    this.send(
      peer,
      stateFrame(vector, Y.encodeStateAsUpdate(doc, peer.vector)),
    );
    peer.vector = vector;
  }
  private scheduleDelivery(peer: Peer) {
    if (peer.deliveryQueued) return;
    peer.deliveryQueued = true;
    this.enqueue(peer, async () => {
      peer.deliveryQueued = false;
      await this.authorized(peer, false, () => this.sendState(peer));
    });
  }
  private async receive(peer: Peer, bytes: Uint8Array) {
    let parsed: ReturnType<typeof parseFrame>;
    try {
      parsed = parseFrame(bytes);
    } catch {
      throw invalid();
    }
    const { type, payload } = parsed;
    if (!peer.room) {
      if (type !== message.join || peer.scope) throw invalid();
      try {
        peer.scope = parseJoin(payload);
      } catch {
        throw invalid();
      }
      await this.authorized(peer, false, (writable) => {
        const scope = peer.scope!;
        const key = `${scope.workspaceId}:${scope.documentId}:${scope.generation}`;
        let room = this.rooms.get(key);
        if (
          room &&
          !room.peers.size &&
          Date.now() - room.idleSince >= limits.idleRoomMs
        ) {
          this.evict(key, room);
          room = undefined;
        }
        if (scope.epoch && room?.epoch !== scope.epoch)
          throw new CollaborationError(4409, "temporary_state_lost");
        if (!room) {
          if (this.rooms.size >= limits.rooms) throw overloaded();
          room = {
            epoch: randomUUID(),
            doc: seedRoom(),
            peers: new Set(),
            idleSince: Date.now(),
          };
          this.rooms.set(key, room);
          log("collaboration_room_created");
        }
        peer.room = room;
        peer.writable = writable;
        room.peers.add(peer);
        this.send(
          peer,
          jsonFrame(message.joined, { epoch: room.epoch, writable }),
        );
        if (peer.room) this.sendState(peer);
      });
      return;
    }
    if (type === message.vector) {
      if (!payload.length || payload.length > limits.vector) throw invalid();
      try {
        if (Y.decodeStateVector(payload).size > 512) throw invalid();
      } catch {
        throw invalid();
      }
      await this.authorized(peer, false, () => {
        peer.vector = payload;
        this.sendState(peer);
      });
      return;
    }
    if (type !== message.update && type !== message.repair) throw invalid();
    if (!peer.writable) throw denied();
    if (type === message.update) peer.attempts = 0;
    else if (++peer.attempts > limits.repairAttempts)
      throw new CollaborationError(4400, "repair_limit");
    let changed: Room | undefined;
    try {
      await this.authorized(peer, true, () => {
        const room = peer.room!;
        const pendingSize = peer.pending.reduce((n, u) => n + u.length, 0);
        if (
          peer.pending.length >= limits.repairAttempts ||
          pendingSize + payload.length > limits.pending
        )
          throw overloaded();
        let candidate: Y.Doc | null;
        try {
          candidate = prepareCandidate(room.doc, [...peer.pending, payload]);
        } catch {
          throw new CollaborationError(4400, "invalid_update");
        }
        if (!candidate) {
          peer.pending.push(payload);
          this.send(
            peer,
            frame(message.needBase, Y.encodeStateVector(room.doc)),
          );
          return;
        }
        peer.pending = [];
        if (Y.equalSnapshots(Y.snapshot(room.doc), Y.snapshot(candidate))) {
          candidate.destroy();
          peer.attempts = 0;
          return;
        }
        room.doc.destroy();
        room.doc = candidate;
        changed = room;
      });
    } catch (error) {
      // A failed transaction after a temporary swap makes this room unavailable.
      // Close every subscriber rather than retaining an uncertain state.
      if (changed) {
        const scope = peer.scope!;
        for (const recipient of changed.peers)
          this.close(
            recipient,
            new CollaborationError(4409, "temporary_state_lost"),
          );
        this.evict(
          `${scope.workspaceId}:${scope.documentId}:${scope.generation}`,
          changed,
        );
      }
      throw error;
    }
    if (changed)
      for (const recipient of changed.peers) {
        this.scheduleDelivery(recipient);
      }
  }

  // HTTP lifecycle mutations request a prompt check after their response.
  // The locks on every mutation and send enforce the actual revocation boundary.
  invalidate() {
    this.invalidated = true;
    if (!this.checking) void this.revalidate();
  }
  private async revalidate() {
    this.checking = true;
    try {
      while (this.invalidated && !this.stopped) {
        this.invalidated = false;
        for (const peer of this.peers)
          if (peer.room) {
            try {
              await this.authorized(peer, false, () => {});
            } catch (error) {
              this.close(
                peer,
                error instanceof CollaborationError
                  ? error
                  : new CollaborationError(1011, "unavailable"),
              );
            }
          }
      }
    } finally {
      this.checking = false;
    }
  }
  private evict(key: string, room: Room) {
    room.doc.destroy();
    this.rooms.delete(key);
    log("collaboration_room_evicted");
  }
  private tick() {
    for (const peer of this.peers) {
      if (
        !peer.alive ||
        (!peer.room && Date.now() >= peer.deadline) ||
        peer.socket.bufferedAmount > limits.outbound
      ) {
        peer.socket.terminate();
        this.disconnect(peer);
        continue;
      }
      peer.alive = false;
      if (peer.socket.readyState === WebSocket.OPEN) peer.socket.ping();
    }
    for (const [key, room] of this.rooms)
      if (!room.peers.size && Date.now() - room.idleSince >= limits.idleRoomMs)
        this.evict(key, room);
    this.invalidate();
  }
  /** Local operational counters contain no account or document identities. */
  counts() {
    return {
      connections: this.sockets.clients.size,
      rooms: this.rooms.size,
      handshakes: this.handshakes.size,
    };
  }
  async onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
    this.server?.off("upgrade", this.upgrade);
    for (const socket of this.handshakes) socket.destroy();
    this.handshakes.clear();
    const closing = [...this.peers];
    const drained = Promise.all(
      closing.map(
        (peer) =>
          new Promise<void>((resolve) =>
            peer.socket.once("close", () => resolve()),
          ),
      ),
    );
    for (const peer of closing) {
      peer.socket.close(1001, "server_shutdown");
      this.disconnect(peer);
    }
    let timeout: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      drained,
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, 250);
      }),
    ]);
    clearTimeout(timeout);
    for (const socket of this.sockets.clients)
      if (socket.readyState !== WebSocket.CLOSED) socket.terminate();
    for (const [key, room] of this.rooms) this.evict(key, room);
    await new Promise<void>((resolve) => this.sockets.close(() => resolve()));
    log("collaboration_shutdown");
  }
}
