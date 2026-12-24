import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { buildSpaPageMetadata, loadSpaPortalData } from "@/lib/spa-portal-data";
import { SpaBookingClient } from "./SpaBookingClient";
import "./spa-portal.css";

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
  return buildSpaPageMetadata({ slug, locationCode: location });
}

export default async function PublicSpaBookingPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ location?: string; source?: string; zone?: string; tab?: string }>;
}) {
  const { slug } = await props.params;
  const { location: locationCode, source, zone, tab } = await props.searchParams;

  const data = await loadSpaPortalData(slug, locationCode);
  if (!data) notFound();

  return (
    <div>
      <SpaBookingClient
        slug={data.slug}
        source={source ?? null}
        zone={zone ?? null}
        initialTab={tab ?? null}
        spa={data.spa}
        locations={data.locations}
        services={data.services}
        therapists={data.therapists}
        equipment={data.equipment}
        packages={data.packages}
        membershipPlans={data.membershipPlans}
        retailProducts={data.retailProducts}
        popularServiceIds={data.popularServiceIds}
        onlinePaymentAvailable={data.onlinePaymentAvailable}
        loyaltyProgram={data.loyaltyProgram}
      />
    </div>
  );
}
