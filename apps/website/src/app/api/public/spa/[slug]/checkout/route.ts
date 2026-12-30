import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resolveCountryIso2 } from "@hotel-pms/types";
import { resolveBookingOrigin } from "@/lib/booking-engine/request-origin";
import { readCustomerSessionFromRequest } from "@/lib/spa-customer-auth";
import { initializeSpaOnlineCheckout } from "@/lib/spa-online-checkout";
import { detectVisitorCountryFromHeaders } from "@/lib/visitor-country";

const CheckoutSchema = z.object({
  locationCode: z.string().optional().nullable(),
  zone: z.string().trim().max(60).optional().nullable(),
  kind: z.enum(["STOREFRONT_CART", "APPOINTMENT_PREPAY"]),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(5).max(40),
  customerEmail: z.string().trim().email(),
  redeemPoints: z.coerce.number().int().min(0).optional().nullable(),
  giftCardCode: z.string().trim().max(40).optional().nullable(),
  paymentMode: z.enum(["PAY_ONLINE", "PAY_AT_SPA"]).optional().default("PAY_ONLINE"),
  fulfillmentMode: z.enum(["PICKUP", "DELIVERY"]).optional().default("PICKUP"),
  deliveryAddress: z.string().trim().max(300).optional().nullable(),
  deliveryZoneId: z.string().trim().max(64).optional().nullable(),
  country: z.string().trim().max(80).optional().nullable(),
  currency: z.string().trim().min(3).max(3).optional().nullable(),
  items: z
    .array(
      z.object({
        type: z.enum(["PACKAGE", "MEMBERSHIP", "RETAIL"]),
        id: z.string().uuid(),
        quantity: z.coerce.number().int().min(1).max(20).default(1),
      }),
    )
    .optional(),
  appointment: z
    .object({
      spaServiceId: z.string().uuid(),
      variantId: z.string().uuid().optional().nullable(),
      addonIds: z.array(z.string().uuid()).max(20).optional(),
      therapistId: z.string().uuid().optional().nullable(),
      roomId: z.string().uuid().optional().nullable(),
      resourceId: z.string().uuid().optional().nullable(),
      equipmentId: z.string().uuid().optional().nullable(),
      deliveryMode: z.enum(["IN_SPA", "HOTEL_ROOM", "HOME_SERVICE", "OFFICE_SERVICE"]).optional(),
      deliveryAddress: z.string().trim().max(300).optional().nullable(),
      guestCount: z.coerce.number().int().min(1).max(6).optional().default(1),
      groupMode: z.enum(["SEQUENTIAL", "PARALLEL"]).optional().default("SEQUENTIAL"),
      scheduledStartIso: z.string().datetime(),
      customerType: z.enum(["EXTERNAL", "HOTEL_GUEST"]).optional(),
      roomNumber: z.string().trim().max(24).optional().nullable(),
      notes: z.string().trim().max(400).optional().nullable(),
      consultationChannel: z.enum(["CHAT", "VOICE", "VIDEO"]).optional().nullable(),
      intakes: z.array(z.object({
        appointmentItemId: z.string().uuid().nullable().optional(),
        fieldKey: z.string().trim().min(1).max(60),
        label: z.string().trim().min(1).max(160),
        value: z.string().max(2000).nullable().optional(),
      })).max(100).optional(),
      consents: z.array(z.object({
        appointmentItemId: z.string().uuid().nullable().optional(),
        templateId: z.string().uuid().nullable().optional(),
        title: z.string().trim().min(1).max(160),
        body: z.string().max(8000),
        version: z.string().trim().min(1).max(20).optional(),
        signedName: z.string().max(160).nullable().optional(),
      })).max(40).optional(),
      patchTestDate: z.string().trim().max(40).nullable().optional(),
    })
    .optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  let body: z.infer<typeof CheckoutSchema>;
  try {
    body = CheckoutSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid checkout request" },
      { status: 400 },
    );
  }

  try {
    const origin = resolveBookingOrigin(req.headers, process.env.NEXT_PUBLIC_BOOKING_URL);
    const detectedCountry =
      resolveCountryIso2(body.country) ||
      detectVisitorCountryFromHeaders(req.headers);
    const initialized = await initializeSpaOnlineCheckout({
      slug,
      origin,
      locationCode: body.locationCode,
      zone: body.zone ?? null,
      kind: body.kind,
      customerName: body.customerName,
      customerPhone: body.customerPhone,
      customerEmail: body.customerEmail,
      redeemPoints: body.redeemPoints ?? null,
      giftCardCode: body.giftCardCode ?? null,
      paymentMode: body.paymentMode,
      fulfillmentMode: body.fulfillmentMode,
      deliveryAddress: body.deliveryAddress ?? null,
      deliveryZoneId: body.deliveryZoneId ?? null,
      customerCurrency: body.currency ? body.currency.toUpperCase() : null,
      detectedCountry,
      resolveSessionEmail: (orgId, propId) => readCustomerSessionFromRequest(req, orgId, propId)?.email ?? null,
      items: body.items,
      appointment: body.appointment,
    });
    return NextResponse.json(initialized, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unable to start online payment" },
      { status: 400 },
    );
  }
}
