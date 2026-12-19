import { argon2, randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { HttpException, UnprocessableEntityException } from "@nestjs/common";

export const randomToken = () => randomBytes(32).toString("base64url");
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const params = "m=65536,t=3,p=1";
const prefix = "$argon2id$v=19$" + params + "$";
let inFlight = 0;
async function derive(message: string, nonce: Buffer) {
  if (inFlight >= 2) throw new HttpException("Busy", 429);
  inFlight++;
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      argon2(
        "argon2id",
        {
          message,
          nonce,
          memory: 65536,
          passes: 3,
          parallelism: 1,
          tagLength: 32,
        },
        (error, key) => (error ? reject(error) : resolve(key)),
      ),
    );
  } finally {
    inFlight--;
  }
}
const encode = (v: Buffer) => v.toString("base64").replace(/=+$/, "");
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return prefix + encode(salt) + "$" + encode(await derive(password, salt));
}
export async function verifyPassword(password: string, hash?: string) {
  const fields = hash?.startsWith(prefix)
    ? hash.slice(prefix.length).split("$")
    : [];
  const salt = fields[0] ? Buffer.from(fields[0], "base64") : randomBytes(16);
  const expected = fields[1]
    ? Buffer.from(fields[1], "base64")
    : randomBytes(32);
  const actual = await derive(password, salt);
  return (
    fields.length === 2 &&
    expected.length === 32 &&
    timingSafeEqual(actual, expected)
  );
}
export function checkStrength(value: string, email: string) {
  const simple = value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (
    [...value].length < 15 ||
    [...value].length > 128 ||
    /\p{Cs}/u.test(value) ||
    !simple ||
    /^(?:passw[o0]rd|letmein|welcome|qwerty|iloveyou|admin|syncharbor|changeme|1234567890?|correcthorsebatterystaple|thisismypassword|verysecurepassword|abc123)+\d*$/u.test(
      simple,
    ) ||
    /^(.{1,12})\1+.{0,2}$/u.test(simple) ||
    value.toLowerCase().includes(email)
  )
    throw new UnprocessableEntityException();
}
