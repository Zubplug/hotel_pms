import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { buildSpaPageMetadata, loadSpaPortalData } from "@/lib/spa-portal-data";
import { ProductDetailPageClient } from "../../components/ProductDetailPageClient";
import "../../spa-portal.css";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#17251F",
};

export async function generateMetadata(props: {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ location?: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  const { location } = await props.searchParams;
  return buildSpaPageMetadata({ slug, locationCode: location, sectionTitle: "Product Details" });
}

export default async function SpaProductDetailPage(props: {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ location?: string }>;
}) {
  const { slug, id } = await props.params;
  const { location } = await props.searchParams;
  const data = await loadSpaPortalData(slug, location);
  if (!data) notFound();

  const product = data.retailProducts.find((p) => p.id === id);
  if (!product) notFound();

  const relatedProducts = data.retailProducts.filter(
    (p) => p.id !== product.id && p.inStock !== false && p.availableQty > 0,
  );

  return (
    <ProductDetailPageClient
      slug={data.slug}
      locationCode={data.spa.code}
      spa={data.spa}
      locations={data.locations}
      product={product}
      relatedProducts={relatedProducts}
    />
  );
}
