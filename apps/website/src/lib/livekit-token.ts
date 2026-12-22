import crypto from 'crypto';

function b64url(buf: Buffer | string): string {
  const b = typeof buf === 'string' ? Buffer.from(buf) : buf;
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function issueLiveKitToken(params: {
  roomName: string;
  identity: string;
  displayName?: string;
  ttlSeconds?: number;
  canPublish?: boolean;
  canSubscribe?: boolean;
}): { token: string; url: string } | null {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) return null;

  const now = Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? 3600;
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: apiKey,
    sub: params.identity,
    iat: now,
    nbf: now,
    exp: now + ttl,
    jti: crypto.randomUUID(),
    video: {
      room: params.roomName,
      roomJoin: true,
      canPublish: params.canPublish ?? true,
      canSubscribe: params.canSubscribe ?? true,
      canPublishData: true,
    },
    name: params.displayName || params.identity,
  };

  const headerB64 = b64url(JSON.stringify(header));
  const payloadB64 = b64url(JSON.stringify(payload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = crypto.createHmac('sha256', apiSecret).update(signingInput).digest();
  const token = `${signingInput}.${b64url(sig)}`;
  return { token, url };
}