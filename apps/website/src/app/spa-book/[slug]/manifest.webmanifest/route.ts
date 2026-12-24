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

  return NextResponse.json(
    {
      name,
      short_name: name.slice(0, 14),
      description: `Book treatments, consultations, products, salon, barber and wellness packages at ${name}.`,
      id: `/spa-book/${encodeURIComponent(slug)}`,
      start_url: `/spa-book/${encodeURIComponent(slug)}`,
      scope: `/spa-book/${encodeURIComponent(slug)}`,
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
        "Cache-Control": "public, max-age=3600",
      },
    },
  );
}
