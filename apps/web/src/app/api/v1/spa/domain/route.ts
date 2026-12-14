import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { hasEntitlement } from '@/lib/auth/entitlement';

const HOSTNAME_RE = /^(?=.{4,253}$)([a-z0-9-]+\.)+[a-z]{2,63}$/;

const ActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('REQUEST_DOMAIN'),
    propertyId: z.string().uuid().optional().nullable(),
    domain: z.string().trim().min(4).max(253),
  }),
  z.object({
    action: z.literal('SAVE_DOMAIN'),
    propertyId: z.string().uuid().optional().nullable(),
    customDomain: z.string().trim().max(253).nullable(),
  }),
  z.object({
    action: z.literal('VERIFY_DNS'),
    propertyId: z.string().uuid().optional().nullable(),
  }),
]);

async function attachVercelHostname(domain: string): Promise<{ attached: boolean }> {
  const token = process.env.VERCEL_API_TOKEN;
  const projectId = process.env.VERCEL_PROJECT_ID;
  if (!token || !projectId) return { attached: false };

  const url = new URL(`https://api.vercel.com/v10/projects/${encodeURIComponent(projectId)}/domains`);
  if (process.env.VERCEL_TEAM_ID) url.searchParams.set('teamId', process.env.VERCEL_TEAM_ID);
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: domain }),
    cache: 'no-store',
  });
  if (res.ok || res.status === 409) return { attached: true };
  return { attached: false };
}

function slugifyBase(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'spa';
}

export async function GET(req: NextRequest) {
  const propertyId = req.nextUrl.searchParams.get('propertyId');
  const authRes = await authorizeSpaApi({
    propertyId,
    permission: { resource: 'spa.settings', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;
  if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  const [property, bookingSite, hasCustomDomainAddon, domainRequests] = await Promise.all([
    prisma.property.findUnique({
      where: { id: ctx.propertyId },
      select: {
        name: true,
        code: true,
        propertyType: true,
        organization: { select: { slug: true } },
        bookingEngineConfig: { select: { publicSlug: true } },
      },
    }),
    prisma.bookingSite.findUnique({
      where: { propertyId: ctx.propertyId },
      select: {
        publicSlug: true,
        customDomain: true,
        domainStatus: true,
        verificationToken: true,
        verifiedAt: true,
        status: true,
      },
    }),
    hasEntitlement(ctx.organizationId, 'ADDON_CUSTOM_DOMAIN', ctx.propertyId),
    prisma.customDomainRequest.findMany({
      where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId },
      orderBy: [{ createdAt: 'desc' }],
      take: 10,
      select: { id: true, domain: true, status: true, createdAt: true },
    }),
  ]);

  const publicSlug =
    bookingSite?.publicSlug ||
    property?.bookingEngineConfig?.publicSlug ||
    property?.organization?.slug ||
    property?.code ||
    null;

  return NextResponse.json({
    websiteOrigin: (process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://lodgecore.zubplug.com.ng').replace(/\/$/, ''),
    propertyType: property?.propertyType ?? 'STANDALONE_SPA',
    publicSlug,
    bookingSite,
    hasCustomDomainAddon,
    domainRequests,
  });
}

export async function POST(req: NextRequest) {
  let body: z.infer<typeof ActionSchema>;
  try {
    body = ActionSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid domain payload' }, { status: 400 });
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
    if (body.action === 'REQUEST_DOMAIN') {
      const domain = body.domain.trim().toLowerCase();
      if (!HOSTNAME_RE.test(domain)) {
        return NextResponse.json({ error: 'Enter a valid hostname (e.g. book.yourspa.com)' }, { status: 400 });
      }
      const existing = await prisma.customDomainRequest.findFirst({
        where: { domain, status: { notIn: ['REJECTED', 'CANCELLED'] } },
        select: { id: true, propertyId: true },
      });
      if (existing && existing.propertyId !== ctx.propertyId) {
        return NextResponse.json({ error: 'This domain is already requested by another property' }, { status: 409 });
      }
      const price = await prisma.billingPrice.findFirst({
        where: { product: { code: 'ADDON_CUSTOM_DOMAIN', active: true }, interval: 'month' },
        orderBy: { amount: 'asc' },
        select: { id: true, amount: true, currency: true },
      });
      const created = existing
        ? await prisma.customDomainRequest.findUnique({ where: { id: existing.id } })
        : await prisma.customDomainRequest.create({
            data: {
              organizationId: ctx.organizationId,
              propertyId: ctx.propertyId,
              domain,
              status: 'REQUESTED',
              billingPriceId: price?.id ?? null,
              amount: price?.amount ?? 0,
              currency: price?.currency ?? 'NGN',
              metadata: { source: 'spa_settings' },
            },
          });
      return NextResponse.json({ domainRequest: created }, { status: 201 });
    }

    if (body.action === 'SAVE_DOMAIN') {
      const customDomain = body.customDomain?.trim().toLowerCase() || null;
      if (customDomain) {
        if (!HOSTNAME_RE.test(customDomain)) {
          return NextResponse.json({ error: 'Enter a valid hostname (e.g. book.yourspa.com)' }, { status: 400 });
        }
        const hasAddon = await hasEntitlement(ctx.organizationId, 'ADDON_CUSTOM_DOMAIN', ctx.propertyId);
        const approved = await prisma.customDomainRequest.findFirst({
          where: {
            organizationId: ctx.organizationId,
            propertyId: ctx.propertyId,
            domain: customDomain,
            status: 'ACTIVE',
          },
          select: { id: true },
        });
        if (!hasAddon || !approved) {
          return NextResponse.json(
            { error: 'The Custom Domain add-on must be active and approved in Portal Billing first.' },
            { status: 402 },
          );
        }
      }

      const property = await prisma.property.findUnique({
        where: { id: ctx.propertyId },
        select: {
          name: true,
          code: true,
          organization: { select: { slug: true } },
          bookingEngineConfig: { select: { publicSlug: true } },
        },
      });
      const defaultSlug =
        property?.bookingEngineConfig?.publicSlug ||
        property?.organization?.slug ||
        slugifyBase(property?.name || property?.code || ctx.propertyId);

      const verificationToken = customDomain ? `lodgecore-booking-${crypto.randomUUID()}` : null;
      const site = await prisma.bookingSite.upsert({
        where: { propertyId: ctx.propertyId },
        create: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          publicSlug: defaultSlug,
          siteName: property?.name || 'Spa & Wellness Portal',
          status: 'PUBLISHED',
          customDomain,
          domainStatus: customDomain ? 'PENDING' : null,
          verificationToken,
          verifiedAt: null,
        },
        update: {
          customDomain,
          domainStatus: customDomain ? 'PENDING' : null,
          verificationToken,
          verifiedAt: null,
          status: 'PUBLISHED',
        },
      });
      return NextResponse.json({ bookingSite: site });
    }

    // VERIFY_DNS
    const site = await prisma.bookingSite.findUnique({
      where: { propertyId: ctx.propertyId },
      select: { id: true, customDomain: true, verificationToken: true },
    });
    if (!site?.customDomain || !site.verificationToken) {
      return NextResponse.json({ error: 'Save a custom domain first before verifying DNS.' }, { status: 400 });
    }
    const hasAddon = await hasEntitlement(ctx.organizationId, 'ADDON_CUSTOM_DOMAIN', ctx.propertyId);
    if (!hasAddon) {
      return NextResponse.json({ error: 'Custom Domain add-on entitlement is not active.' }, { status: 402 });
    }
    const records = await dns.resolveTxt(site.customDomain).catch(() => []);
    const flat = records.flat();
    if (!flat.includes(site.verificationToken)) {
      return NextResponse.json(
        { error: `TXT record "${site.verificationToken}" not found yet for ${site.customDomain}. DNS propagation can take a few minutes.` },
        { status: 400 },
      );
    }

    const vercel = await attachVercelHostname(site.customDomain);
    const updated = await prisma.bookingSite.update({
      where: { id: site.id },
      data: {
        domainStatus: vercel.attached ? 'ACTIVE' : 'VERIFIED',
        verifiedAt: new Date(),
        status: 'PUBLISHED',
      },
    });
    return NextResponse.json({ bookingSite: updated });
  } catch (err) {
    return handleSpaApiError(err, 'Failed to configure Spa custom domain');
  }
}
