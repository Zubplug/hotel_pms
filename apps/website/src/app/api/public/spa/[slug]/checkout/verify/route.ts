import { NextRequest, NextResponse } from "next/server";
import { verifyAndFulfillSpaCheckout } from "@/lib/spa-online-checkout";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const reference =
    req.nextUrl.searchParams.get("reference") ||
    req.nextUrl.searchParams.get("paymentRef") ||
    req.nextUrl.searchParams.get("trxref") ||
    "";

  if (!reference.trim()) {
    return NextResponse.json({ error: "Payment reference is required" }, { status: 400 });
  }

  try {
    const result = await verifyAndFulfillSpaCheckout({ slug, reference });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Payment verification failed" },
      { status: 400 },
    );
  }
}
