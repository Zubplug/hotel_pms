import { ImageResponse } from "next/og";
import { NextResponse, type NextRequest } from "next/server";
import { signPublicCatalogUrl } from "@hotel-pms/storage";
import { extractSpaAppIconUrl, extractSpaLogoUrl } from "@hotel-pms/types";
import { resolvePublicSpaTarget } from "@/lib/spa-booking";

export const runtime = "nodejs";

const ICON_SIZES: Record<string, { size: number; maskable: boolean }> = {
  "180": { size: 180, maskable: false },
  "192": { size: 192, maskable: false },
  "512": { size: 512, maskable: false },
  "maskable-512": { size: 512, maskable: true },
};

function safeHex(value: string | null | undefined, fallback: string) {
  const raw = (value || "").trim();
  return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(raw) ? raw : fallback;
}

async function loadLogoDataUri(logoUrl: string | null | undefined, origin: string) {
  if (!logoUrl) return null;
  try {
    const absoluteUrl = /^https?:\/\//i.test(logoUrl) ? logoUrl : new URL(logoUrl, origin).toString();
    const res = await fetch(absoluteUrl, { cache: "no-store" });
    if (!res.ok) return null;
    const contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"].includes(contentType)) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length === 0 || buffer.length > 4_000_000) return null;
    return `data:${contentType === "image/jpg" ? "image/jpeg" : contentType};base64,${buffer.toString("base64")}`;
  } catch {
    return null;
  }
}

// Use the public origin. Behind a reverse proxy, req.nextUrl.origin is the
// internal container address, which phones cannot load.
function publicOrigin(req: NextRequest) {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.nextUrl.protocol.replace(":", "") || "https";
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host")?.split(",")[0]?.trim() || req.nextUrl.host;
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest, context: { params: Promise<{ slug: string; size: string }> }) {
  const { slug, size: sizeKey } = await context.params;
  const spec = ICON_SIZES[sizeKey];
  if (!spec) {
    return NextResponse.json({ error: "Unsupported icon size" }, { status: 404 });
  }

  const fallbackFile = spec.maskable
    ? "/spa-portal/icon-maskable-512.png"
    : spec.size === 512
      ? "/spa-portal/icon-512.png"
      : "/spa-portal/icon-192.png";

  const resolved = await resolvePublicSpaTarget(slug).catch(() => null);
  const rawIconUrl =
    extractSpaAppIconUrl(resolved?.location.deliveryFeeConfig) ||
    extractSpaLogoUrl(resolved?.location.deliveryFeeConfig) ||
    resolved?.property.bookingSite?.logoUrl ||
    resolved?.organization.logoUrl ||
    null;
  const logoUrl = rawIconUrl ? await signPublicCatalogUrl(rawIconUrl) : null;
  const brandColor = safeHex(
    resolved?.property.bookingSite?.primaryColor || resolved?.organization.primaryColor,
    "#16241e",
  );
  const origin = publicOrigin(req);
  const logoDataUri = await loadLogoDataUri(logoUrl, origin);

  if (!logoDataUri) {
    return new Response(null, { status: 307, headers: { Location: fallbackFile, "Cache-Control": "public, max-age=300" } });
  }

  const { size, maskable } = spec;
  const tileSize = Math.round(size * (maskable ? 0.72 : 0.84));
  const tileRadius = Math.round(tileSize * 0.22);
  const logoSize = Math.round(tileSize * 0.74);

  try {
    const image = new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: brandColor,
          }}
        >
          <div
            style={{
              width: tileSize,
              height: tileSize,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "#faf7f2",
              borderRadius: tileRadius,
            }}
          >
            <img
              src={logoDataUri}
              alt=""
              width={logoSize}
              height={logoSize}
              style={{ objectFit: "contain" }}
            />
          </div>
        </div>
      ),
      { width: size, height: size },
    );

    return new Response(image.body, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return new Response(null, { status: 307, headers: { Location: fallbackFile, "Cache-Control": "public, max-age=300" } });
  }
}
