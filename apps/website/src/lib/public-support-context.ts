import crypto from "node:crypto";

type SupportProperty = { id: string; name: string; code: string };

export type PublicSupportContext = {
  organizationId: string;
  properties: SupportProperty[];
  identityHash: string;
  expiresAt: number;
};

function secret() {
  const value = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET or NEXTAUTH_SECRET is required for public support context");
  return value;
}

function sign(payload: string) {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function issuePublicSupportContext(input: Omit<PublicSupportContext, "expiresAt">) {
  const payload = Buffer.from(JSON.stringify({ ...input, expiresAt: Date.now() + 15 * 60 * 1000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function publicSupportIdentityHash(email: string, phone: string) {
  const identity = `${email.trim().toLowerCase()}|${phone.replace(/[^\d+]/g, "").replace(/^00/, "+")}`;
  return crypto.createHmac("sha256", secret()).update(identity).digest("base64url");
}

export function readPublicSupportContext(value: string | null): PublicSupportContext | null {
  if (!value) return null;
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return null;
  const expected = sign(payload);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(actualBuffer, expectedBuffer)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as PublicSupportContext;
    if (!parsed.organizationId || !parsed.identityHash || !Array.isArray(parsed.properties) || parsed.expiresAt < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
