import {
  ForbiddenException,
  HttpException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { Database } from "./database.js";
import { digest, randomToken } from "./password.js";
import type { Prisma } from "./generated/client.js";
import type { IncomingMessage } from "node:http";

const local =
  "http://127.0.0.1:" +
  (process.env.SYNCHARBOR_BROWSER === "1" ? "4417" : "4317");
export const origin = process.env.SYNCHARBOR_HTTPS_ORIGIN ?? local;
if (
  origin !== local &&
  (!origin.startsWith("https://") || new URL(origin).origin !== origin)
)
  throw Error("Invalid origin");
const secure = origin.startsWith("https://");
const base =
  (secure ? "__Host-" : "") +
  "syncharbor" +
  (process.env.SYNCHARBOR_BROWSER === "1" ? "Test" : "");
const attributes = {
  secure,
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
};
export const lifetime = 12 * 3600000,
  idle = 30 * 60000;
export function setSession(res: Response, raw?: string) {
  res.clearCookie(base + "Challenge", attributes);
  if (raw) res.cookie(base, raw, { ...attributes, maxAge: lifetime });
  else res.clearCookie(base, attributes);
}
function cookie(req: Pick<IncomingMessage, "headers">, key: string) {
  const values =
    req.headers.cookie?.split(/;\s*/).filter((v) => v.startsWith(key + "=")) ??
    [];
  return values.length === 1 ? values[0]!.slice(key.length + 1) : "";
}
export const token = (req: Pick<IncomingMessage, "headers">) =>
  cookie(req, base);
export const csrfFor = (raw: string) => digest("csrf:" + raw);
const secret = randomBytes(32);
const mac = (v: string) => createHmac("sha256", secret).update(v).digest("hex");
const matches = (v: string, expected: string) =>
  /^[a-f0-9]{64}$/.test(v) &&
  timingSafeEqual(Buffer.from(v), Buffer.from(expected));
export function challenge(req: Request, res: Response) {
  const value = Date.now() + "." + randomToken();
  res.cookie(base + "Challenge", value, { ...attributes, maxAge: 600000 });
  return { csrf: mac(value + ":" + token(req)) };
}
export function requireOrigin(req: Request) {
  if (req.headers.origin !== origin || Object.keys(req.query).length)
    throw new ForbiddenException();
}
export function preauth(req: Request) {
  requireOrigin(req);
  const value = cookie(req, base + "Challenge");
  if (
    !/^\d{13}\.[\w-]{43}$/.test(value) ||
    Date.now() - Number(value.slice(0, 13)) >= 600000 ||
    !matches(req.get("X-CSRF-Token") ?? "", mac(value + ":" + token(req)))
  )
    throw new ForbiddenException();
}

export function active(now = new Date()) {
  return {
    revokedAt: null,
    expiresAt: { gt: now },
    activeAt: { gt: new Date(+now - idle) },
    account: { enabled: true },
  };
}
export type Principal = { accountId: string; id: string };
export type AuthRequest = Request & { principal: Principal };
export async function authenticate(
  db: Database,
  req: Pick<IncomingMessage, "headers">,
) {
  const raw = token(req);
  if (!/^[\w-]{43}$/.test(raw)) throw new UnauthorizedException();
  const session = await db.client.session.findFirst({
    where: { tokenDigest: digest(raw), ...active() },
    select: { id: true, accountId: true, csrfDigest: true },
  });
  if (!session) throw new UnauthorizedException();
  return session;
}
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private db: Database) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    if (req.method !== "GET" || req.headers.origin) requireOrigin(req);
    const session = await authenticate(this.db, req);
    if (req.get("X-Session-Id") && req.get("X-Session-Id") !== session.id)
      throw new UnauthorizedException();
    if (
      req.method !== "GET" &&
      !matches(digest(req.get("X-CSRF-Token") ?? ""), session.csrfDigest)
    )
      throw new ForbiddenException();
    req.principal = { id: session.id, accountId: session.accountId };
    return true;
  }
}
// Serialize identity commands per account, then check authorization again under the lock.
export async function lock(tx: Prisma.TransactionClient, account: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${account},0))`;
}
export async function verifySession(
  tx: Prisma.TransactionClient,
  p: Principal,
) {
  await lock(tx, p.accountId);
  const session = await tx.session.findFirst({
    where: { ...p, ...active() },
    select: { expiresAt: true, activeAt: true },
  });
  if (!session) throw new UnauthorizedException();
  return session;
}
export async function authorize(tx: Prisma.TransactionClient, p: Principal) {
  await lock(tx, p.accountId);
  const now = new Date();
  const { count } = await tx.session.updateMany({
    where: { ...p, ...active(now) },
    data: { activeAt: now },
  });
  if (!count) throw new UnauthorizedException();
}
export async function record(
  tx: Prisma.TransactionClient,
  res: Response,
  kind: string,
  accountId?: string,
) {
  const requestId = String(res.getHeader("X-Request-Id"));
  await tx.$executeRaw`INSERT INTO "SecurityEvent"(kind,"requestId","accountId") VALUES (${kind},${requestId}::uuid,${accountId ?? null}::uuid)`;
}

type Bucket = { hits: number; until: number; next: number };
@Injectable()
export class Throttle {
  private buckets = new Map<string, Bucket>();
  workspace(req: AuthRequest, res: Response, action: string) {
    this.take(
      mac("workspace:" + action + ":" + req.principal.accountId),
      60,
      res,
    );
  }
  private take(key: string, max: number, res: Response, backoff = false) {
    const now = Date.now();
    if (this.buckets.size >= 4096)
      for (const [k, v] of this.buckets)
        if (v.until <= now) this.buckets.delete(k);
    const old = this.buckets.get(key);
    const bucket =
      old && old.until > now ? old : { hits: 0, until: now + 900000, next: 0 };
    if (
      bucket.hits >= max ||
      bucket.next > now ||
      (!old && this.buckets.size >= 4096)
    ) {
      res.set(
        "Retry-After",
        String(
          Math.max(
            1,
            Math.ceil(
              ((bucket.hits >= max ? bucket.until : bucket.next) - now) / 1000,
            ),
          ),
        ),
      );
      throw new HttpException("Slow down", 429);
    }
    bucket.hits++;
    if (backoff && bucket.hits >= 3)
      bucket.next = now + 1000 * 2 ** (bucket.hits - 3);
    this.buckets.set(key, bucket);
  }
  reserve(req: Request, res: Response, key: string, register = false) {
    const source = mac(req.socket.remoteAddress ?? "unknown");
    const pair = mac(key + source);
    const account = mac(key);
    this.take(
      (register ? "register" : "auth") + source,
      register ? 24 : 120,
      res,
    );
    this.take(account, 15, res);
    this.take(pair, 5, res, !register);
    return () => {
      this.buckets.delete(pair);
      this.buckets.delete(account);
    };
  }
}
