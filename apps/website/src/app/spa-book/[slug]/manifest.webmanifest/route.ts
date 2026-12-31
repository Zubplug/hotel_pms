import { NextRequest, NextResponse } from "next/server";
import { resolveDisplaySpaName } from "@hotel-pms/types";
import { resolvePublicSpaTarget } from "@/lib/spa-booking";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const resolved = await resolvePublicSpaTarget(slug).catch(() => null);
  const name = resolved
    ? resolveDisplaySpaName(resolved.location.name, resolved.property.name)
    : "LodgeCore Spa";
  const themeColor = resolved?.property.bookingSite?.primaryColor || resolved?.organization.primaryColor || "#1E6B5C";
  const encodedSlug = encodeURIComponent(slug);
  const rawHost = (
    _req.headers.get("x-forwarded-host") ||
    _req.headers.get("host") ||
    ""
  )
    .split(",")[0]
    .trim()
    .split(":")[0]
    .toLowerCase();
  const isPlatformHost =
    !rawHost ||
    rawHost === "lodgecore.zubplug.com.ng" ||
    rawHost === "localhost" ||
    rawHost === "127.0.0.1" ||
    rawHost.endsWith(".vercel.app");

  let isCustomRoot = !isPlatformHost;
  const referer = _req.headers.get("referer");
  if (referer) {
    try {
      const refPath = new URL(referer).pathname;
      if (refPath.startsWith(`/spa-book/${slug}`) || refPath.startsWith(`/spa-book/${encodedSlug}`)) {
        isCustomRoot = false;
      }
    } catch {
      // ignore invalid referer
    }
  }

  const appScope = isCustomRoot ? "/" : `/spa-book/${encodedSlug}`;

  return NextResponse.json(
    {
      name,
      short_name: name.slice(0, 14),
      description: `Book treatments, consultations, products, salon, barber and wellness packages at ${name}.`,
      id: appScope,
      start_url: appScope,
      scope: appScope,
      display: "standalone",
      orientation: "portrait",
      background_color: "#FAF7F2",
      theme_color: themeColor,
      prefer_related_applications: false,
      icons: [
        {
          src: `/spa-book/${encodedSlug}/icon/192`,
          sizes: "192x192",
          type: "image/png",
          purpose: "any",
        },
        {
          src: `/spa-book/${encodedSlug}/icon/512`,
          sizes: "512x512",
          type: "image/png",
          purpose: "any",
        },
        {
          src: `/spa-book/${encodedSlug}/icon/maskable-512`,
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ],
    },
    {
      headers: {
        "Content-Type": "application/manifest+json",
        "Cache-Control": "public, max-age=300",
        "Vary": "Host, Referer",
      },
    },
  );
}
