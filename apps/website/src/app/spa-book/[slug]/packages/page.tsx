import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { buildSpaPageMetadata, loadSpaPortalData } from "@/lib/spa-portal-data";
import { PackagesPageClient } from "../components/PackagesPageClient";
import "../spa-portal.css";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#13221B",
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
    sectionTitle: "Packages & VIP Memberships",
    sectionDescription: "Explore curated spa bundles, couples retreats, wellness packages, and exclusive VIP memberships.",
  });
}

export default async function SpaPackagesPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ location?: string }>;
}) {
  const { slug } = await props.params;
  const { location } = await props.searchParams;
  const data = await loadSpaPortalData(slug, location);
  if (!data) notFound();

  return (
    <PackagesPageClient
      slug={data.slug}
      locationCode={data.spa.code}
      spa={data.spa}
      locations={data.locations}
      packages={data.packages}
      membershipPlans={data.membershipPlans}
    />
  );
}
