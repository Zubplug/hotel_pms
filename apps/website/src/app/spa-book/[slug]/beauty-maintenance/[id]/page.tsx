import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { buildSpaPageMetadata, loadSpaPortalData } from "@/lib/spa-portal-data";
import { isBeautyMaintenanceService } from "../../components/types";
import { ServiceDetailPageClient } from "../../components/ServiceDetailPageClient";
import "../../spa-portal.css";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#4A2933",
};

export async function generateMetadata(props: {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ location?: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  const { location } = await props.searchParams;
  return buildSpaPageMetadata({
    slug,
    locationCode: location,
    sectionTitle: "Beauty & Maintenance Details",
  });
}

export default async function SpaBeautyMaintenanceDetailPage(props: {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ location?: string; therapistId?: string }>;
}) {
  const { slug, id } = await props.params;
  const { location, therapistId } = await props.searchParams;
  const data = await loadSpaPortalData(slug, location);
  if (!data) notFound();

  const service = data.services.find((s) => s.id === id);
  if (!service) notFound();

  const relatedServices = data.services.filter(
    (s) => s.id !== service.id && !s.isConsultation && isBeautyMaintenanceService(s),
  );

  return (
    <ServiceDetailPageClient
      slug={data.slug}
      locationCode={data.spa.code}
      spa={data.spa}
      locations={data.locations}
      service={service}
      therapists={data.therapists}
      relatedServices={relatedServices}
      categoryKey="beauty-maintenance"
      initialTherapistId={therapistId ?? null}
    />
  );
}
