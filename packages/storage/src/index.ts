import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const region = process.env.AWS_REGION || "eu-north-1";
const bucket = process.env.S3_BUCKET || process.env.AWS_S3_BUCKET;
const publicBaseUrl = (process.env.S3_PUBLIC_BASE_URL || "").replace(/\/$/, "");

const client = new S3Client({
  region,
  ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true } : {}),
});

function requireBucket() {
  if (!bucket) throw new Error("S3_BUCKET is not configured");
  return bucket;
}

function encodeKey(key: string) {
  return key.split("/").map(encodeURIComponent).join("/");
}

export function publicObjectUrl(key: string) {
  if (publicBaseUrl) return `${publicBaseUrl}/${encodeKey(key)}`;
  return directObjectUrl(key);
}

function directObjectUrl(key: string) {
  return `https://${requireBucket()}.s3.${region}.amazonaws.com/${encodeKey(key)}`;
}

export function keyFromStoredUrl(value: string) {
  try {
    const url = new URL(value);
    if (publicBaseUrl && value.startsWith(`${publicBaseUrl}/`)) return decodeURIComponent(value.slice(publicBaseUrl.length + 1));
    const host = url.hostname;
    const bucketName = requireBucket();
    const virtualHost = `${bucketName}.s3.${region}.amazonaws.com`;
    if (host === virtualHost || host === `${bucketName}.s3.amazonaws.com`) return decodeURIComponent(url.pathname.slice(1));
  } catch {
    // Stored URLs from Vercel or user-provided policy URLs are not managed by S3.
  }
  return null;
}

export async function uploadObject(input: {
  key: string;
  body: Uint8Array | Buffer;
  contentType: string;
  visibility?: "public" | "private";
}) {
  await client.send(new PutObjectCommand({
    Bucket: requireBucket(),
    Key: input.key,
    Body: input.body,
    ContentType: input.contentType || "application/octet-stream",
    CacheControl: input.visibility === "public" ? "public, max-age=31536000, immutable" : "private, no-store",
    ...(input.visibility === "private" ? { ServerSideEncryption: "AES256" } : {}),
  }));
  return { key: input.key, url: input.visibility === "private" ? directObjectUrl(input.key) : publicObjectUrl(input.key) };
}

export async function signedDownloadUrl(storedUrl: string, expiresIn = 300) {
  const key = keyFromStoredUrl(storedUrl);
  if (!key) return storedUrl;
  return getSignedUrl(client, new GetObjectCommand({ Bucket: requireBucket(), Key: key }), { expiresIn });
}

/**
 * Returns a presigned GET URL for S3 objects under `spa-catalog/` so catalog
 * images (services, products, therapist portraits) render reliably even when
 * the S3 bucket blocks public anonymous reads. External URLs, data URLs, and
 * non-catalog keys are returned unchanged.
 */
export async function signPublicCatalogUrl(storedUrl: string | null | undefined, expiresIn = 3600): Promise<string | null> {
  if (!storedUrl) return null;
  try {
    const key = keyFromStoredUrl(storedUrl);
    if (!key || !key.startsWith("spa-catalog/")) return storedUrl;
    return await getSignedUrl(client, new GetObjectCommand({ Bucket: requireBucket(), Key: key }), { expiresIn });
  } catch {
    return storedUrl;
  }
}

/**
 * Strips temporary presigned query parameters from managed `spa-catalog/` URLs
 * so the canonical non-expiring object URL is always persisted in PostgreSQL.
 */
export function canonicalizeCatalogUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const key = keyFromStoredUrl(trimmed);
    if (key && key.startsWith("spa-catalog/")) return publicObjectUrl(key);
  } catch {
    // leave external or local URLs untouched
  }
  return trimmed;
}

export async function deleteStoredObject(storedUrl: string) {
  const key = keyFromStoredUrl(storedUrl);
  if (!key) return false;
  await client.send(new DeleteObjectCommand({ Bucket: requireBucket(), Key: key }));
  return true;
}
