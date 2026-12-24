import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { buildSpaPageMetadata, loadSpaPortalData } from "@/lib/spa-portal-data";
import { BookPageClient } from "../components/BookPageClient";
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
    sectionTitle: "Book Appointment",
    sectionDescription: "Reserve your spa treatment, salon, barber, or consultation session online.",
  });
}

export default async function SpaBookAppointmentPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    location?: string;
    serviceId?: string;
    variantId?: string;
    addonIds?: string;
    therapistId?: string;
    from?: string;
  }>;
}) {
  const { slug } = await props.params;
  const { location, serviceId, variantId, addonIds, therapistId, from } = await props.searchParams;
  const data = await loadSpaPortalData(slug, location);
  if (!data) notFound();

  return (
    <BookPageClient
      slug={data.slug}
      locationCode={data.spa.code}
      spa={data.spa}
      locations={data.locations}
      services={data.services}
      therapists={data.therapists}
      equipment={data.equipment}
      onlinePaymentAvailable={data.onlinePaymentAvailable}
      loyaltyProgram={data.loyaltyProgram}
      initialServiceId={serviceId ?? null}
      initialVariantId={variantId ?? null}
      initialAddonIds={addonIds ? addonIds.split(",").filter(Boolean) : []}
      initialTherapistId={therapistId ?? null}
      fromCategory={from ?? null}
    />
  );
}
