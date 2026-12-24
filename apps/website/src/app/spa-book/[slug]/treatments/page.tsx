import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { buildSpaPageMetadata, loadSpaPortalData } from "@/lib/spa-portal-data";
import { TreatmentsPageClient } from "../components/TreatmentsPageClient";
import "../spa-portal.css";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#17251F",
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
    sectionTitle: "Spa Treatments",
    sectionDescription: "Explore restorative massages, facials, body scrubs, wraps, aromatherapy, and wellness rituals.",
  });
}

export default async function SpaTreatmentsPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ location?: string }>;
}) {
  const { slug } = await props.params;
  const { location } = await props.searchParams;
  const data = await loadSpaPortalData(slug, location);
  if (!data) notFound();

  return (
    <TreatmentsPageClient
      slug={data.slug}
      locationCode={data.spa.code}
      spa={data.spa}
      locations={data.locations}
      services={data.services}
      therapists={data.therapists}
      popularServiceIds={data.popularServiceIds}
    />
  );
}
