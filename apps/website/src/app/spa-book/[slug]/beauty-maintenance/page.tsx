import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { buildSpaPageMetadata, loadSpaPortalData } from "@/lib/spa-portal-data";
import { BeautyMaintenancePageClient } from "../components/BeautyMaintenancePageClient";
import "../spa-portal.css";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#4A2933",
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
    sectionTitle: "Beauty & Maintenance",
    sectionDescription:
      "Book pedicure and manicure care, fixing of nails and extensions, and lash extension and brow tinting services.",
  });
}

export default async function SpaBeautyMaintenancePage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ location?: string }>;
}) {
  const { slug } = await props.params;
  const { location } = await props.searchParams;
  const data = await loadSpaPortalData(slug, location);
  if (!data) notFound();

  return (
    <BeautyMaintenancePageClient
      slug={data.slug}
      locationCode={data.spa.code}
      spa={data.spa}
      locations={data.locations}
      services={data.services}
      therapists={data.therapists}
    />
  );
}
