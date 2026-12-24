import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { buildSpaPageMetadata, loadSpaPortalData } from "@/lib/spa-portal-data";
import { ProductsPageClient } from "../components/ProductsPageClient";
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
    sectionTitle: "Products Boutique",
    sectionDescription: "Shop luxury skincare, haircare, bodycare, and beauty essentials online.",
  });
}

export default async function SpaProductsPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ location?: string; view?: string }>;
}) {
  const { slug } = await props.params;
  const { location, view } = await props.searchParams;
  const data = await loadSpaPortalData(slug, location);
  if (!data) notFound();

  return (
    <ProductsPageClient
      slug={data.slug}
      locationCode={data.spa.code}
      spa={data.spa}
      locations={data.locations}
      retailProducts={data.retailProducts}
      onlinePaymentAvailable={data.onlinePaymentAvailable}
      loyaltyProgram={data.loyaltyProgram}
      initialView={view ?? null}
    />
  );
}
