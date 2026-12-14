import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { encryptPaymentCredential } from '@/lib/payment-providers/credentials';

const SavePaymentAccountSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  provider: z.enum(['PAYSTACK', 'FLUTTERWAVE']),
  publicKey: z.string().trim().max(240).optional().nullable(),
  secretKey: z.string().trim().max(240).optional().nullable(),
  webhookSecret: z.string().trim().max(240).optional().nullable(),
  currency: z.string().trim().min(3).max(6).default('NGN'),
});

export async function GET(req: NextRequest) {
  const propertyId = req.nextUrl.searchParams.get('propertyId');
  const authRes = await authorizeSpaApi({
    propertyId,
    permission: { resource: 'spa.settings', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;
  if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  const [account, site, property] = await Promise.all([
    prisma.bookingPaymentAccount.findFirst({
      where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId, isActive: true, target: { not: 'PAYROLL' } },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        provider: true,
        mode: true,
        target: true,
        currency: true,
        publicKey: true,
        secretCiphertext: true,
        webhookSecretCiphertext: true,
        secretRef: true,
        updatedAt: true,
      },
    }),
    prisma.bookingSite.findUnique({
      where: { propertyId: ctx.propertyId },
      select: { customDomain: true, domainStatus: true },
    }),
    prisma.property.findUnique({
      where: { id: ctx.propertyId },
      select: { baseCurrency: true },
    }),
  ]);

  const websiteOrigin = (process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://lodgecore.zubplug.com.ng').replace(/\/$/, '');
  const verifiedDomain =
    site?.customDomain && ['VERIFIED', 'ACTIVE'].includes(String(site.domainStatus || '').toUpperCase())
      ? site.customDomain
      : null;

  return NextResponse.json({
    account: account
      ? {
          id: account.id,
          provider: account.provider,
          mode: account.mode,
          target: account.target,
          currency: account.currency,
          publicKey: account.publicKey,
          hasSecret: Boolean(account.secretCiphertext || account.secretRef),
          hasWebhookSecret: Boolean(account.webhookSecretCiphertext),
          updatedAt: account.updatedAt,
        }
      : null,
    defaultCurrency: property?.baseCurrency || 'NGN',
    websiteOrigin,
    webhookUrl: `${websiteOrigin}/api/v1/public/payment/webhook`,
    customDomainWebhookUrl: verifiedDomain ? `https://${verifiedDomain}/api/v1/public/payment/webhook` : null,
  });
}

export async function POST(req: NextRequest) {
  let body: z.infer<typeof SavePaymentAccountSchema>;
  try {
    body = SavePaymentAccountSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid payment configuration' }, { status: 400 });
  }

  const authRes = await authorizeSpaApi({
    propertyId: body.propertyId,
    capability: 'MODULE_SPA_ONLINE_BOOKING',
    permission: { resource: 'spa.settings', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;
  if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  try {
    const existing = await prisma.bookingPaymentAccount.findFirst({
      where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId, target: 'BOOKING_ENGINE' },
      select: { id: true, secretCiphertext: true, webhookSecretCiphertext: true, provider: true },
    });

    const newSecret = body.secretKey?.trim() || '';
    const newWebhookSecret = body.webhookSecret?.trim() || '';

    if (!newSecret && (!existing?.secretCiphertext || existing.provider !== body.provider)) {
      return NextResponse.json(
        { error: `${body.provider === 'PAYSTACK' ? 'Paystack' : 'Flutterwave'} secret key is required` },
        { status: 400 },
      );
    }
    if (body.provider === 'FLUTTERWAVE' && !newWebhookSecret && (!existing?.webhookSecretCiphertext || existing.provider !== 'FLUTTERWAVE')) {
      return NextResponse.json(
        { error: 'Flutterwave webhook secret hash is required for secure webhook verification' },
        { status: 400 },
      );
    }

    const encryptedSecret = newSecret ? encryptPaymentCredential(newSecret) : existing!.secretCiphertext!;
    // Paystack verifies webhooks with HMAC-SHA512 using the Paystack secret key by default if separate webhook secret isn't passed.
    const encryptedWebhookSecret = newWebhookSecret
      ? encryptPaymentCredential(newWebhookSecret)
      : body.provider === 'PAYSTACK'
        ? (newSecret ? encryptPaymentCredential(newSecret) : existing?.webhookSecretCiphertext || encryptedSecret)
        : existing!.webhookSecretCiphertext!;

    await prisma.bookingPaymentAccount.updateMany({
      where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId, target: { not: 'PAYROLL' } },
      data: { isActive: false },
    });

    const saved = existing
      ? await prisma.bookingPaymentAccount.update({
          where: { id: existing.id },
          data: {
            provider: body.provider,
            mode: 'CUSTOMER',
            target: 'BOOKING_ENGINE',
            currency: body.currency.toUpperCase(),
            publicKey: body.publicKey?.trim() || null,
            secretCiphertext: encryptedSecret,
            webhookSecretCiphertext: encryptedWebhookSecret,
            secretRef: null,
            webhookSecretRef: null,
            isActive: true,
          },
          select: { id: true, provider: true, mode: true, currency: true, publicKey: true, updatedAt: true },
        })
      : await prisma.bookingPaymentAccount.create({
          data: {
            organizationId: ctx.organizationId,
            propertyId: ctx.propertyId,
            provider: body.provider,
            mode: 'CUSTOMER',
            target: 'BOOKING_ENGINE',
            currency: body.currency.toUpperCase(),
            publicKey: body.publicKey?.trim() || null,
            secretCiphertext: encryptedSecret,
            webhookSecretCiphertext: encryptedWebhookSecret,
            isActive: true,
          },
          select: { id: true, provider: true, mode: true, currency: true, publicKey: true, updatedAt: true },
        });

    return NextResponse.json({
      account: {
        ...saved,
        hasSecret: true,
        hasWebhookSecret: true,
      },
    });
  } catch (err) {
    return handleSpaApiError(err, 'Failed to save payment gateway credentials');
  }
}
