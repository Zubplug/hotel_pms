import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { buildSpaPageMetadata, loadSpaPortalData } from "@/lib/spa-portal-data";
import { BarberPageClient } from "../components/BarberPageClient";
import "../spa-portal.css";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#16110D",
};

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ location?: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  const { location } = await props.searchParams;
  return buildSpaPageMetadata({
    slug,
    locationCode: location,
    sectionTitle: "Barber Services",
    sectionDescription: "Precision haircuts, beard trimming, beard sculpting, hair washing, and executive grooming packages.",
  });
}

export default async function SpaBarberPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ location?: string }>;
}) {
  const { slug } = await props.params;
  const { location } = await props.searchParams;
  const data = await loadSpaPortalData(slug, location);
  if (!data) notFound();

  return (
    <BarberPageClient
      slug={data.slug}
      locationCode={data.spa.code}
      spa={data.spa}
      locations={data.locations}
      services={data.services}
      therapists={data.therapists}
    />
  );
}
