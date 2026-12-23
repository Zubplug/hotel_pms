import { NextRequest, NextResponse } from "next/server";
import { resolvePublicSpaTarget } from "@/lib/spa-booking";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const resolved = await resolvePublicSpaTarget(slug).catch(() => null);
  const name = resolved?.location.name || "LodgeCore Spa";
  const themeColor = resolved?.property.bookingSite?.primaryColor || resolved?.organization.primaryColor || "#1E6B5C";

  return NextResponse.json(
    {
      name,
      short_name: name.slice(0, 14),
      description: `Book treatments, consultations, products, salon, barber and wellness packages at ${name}.`,
      start_url: `/spa-book/${encodeURIComponent(slug)}`,
      scope: `/spa-book/${encodeURIComponent(slug)}`,
      display: "standalone",
      orientation: "portrait",
      background_color: "#FAF7F2",
      theme_color: themeColor,
      icons: [
        {
          src: "/spa-portal/hero-sanctuary.jpg",
          sizes: "512x512",
          type: "image/jpeg",
          purpose: "any",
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
