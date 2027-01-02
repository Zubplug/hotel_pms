'use server';

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { revalidatePath } from 'next/cache';
import prisma from '@hotel-pms/db';
import { requireHQAdmin } from '@/lib/auth/hq';

type Result = { ok: true; message?: string } | { ok: false; error: string };

function metadataObject(metadata: unknown): Record<string, unknown> {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return {};
  return metadata as Record<string, unknown>;
}

function metadataString(metadata: unknown, key: string) {
  const value = metadataObject(metadata)[key];
  return typeof value === 'string' ? value : null;
}

function domainOrigins(domain: string) {
  return [`https://${domain}`, `https://www.${domain}`];
}

function createPublishableKey() {
  return `pk_live_${crypto.randomBytes(24).toString('base64url')}`;
}

export async function activateCustomDomainRequest(id: string, selectedTarget?: string): Promise<Result> {
  try {
    const admin = await requireHQAdmin();
    const request = await prisma.customDomainRequest.findUnique({
      where: { id },
      select: { organizationId: true, propertyId: true, domain: true, status: true, metadata: true },
    });
    if (!request || request.status !== 'PAID') {
      throw new Error('A paid request is required before activation.');
    }
    const entitlement = await prisma.entitlement.findFirst({
      where: {
        organizationId: request.organizationId,
        propertyId: request.propertyId,
        productCode: 'ADDON_CUSTOM_DOMAIN',
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    if (!entitlement) {
      throw new Error('Payment received, but the custom-domain entitlement has not been reconciled yet.');
    }

    const customWebsite = await prisma.customWebsiteRequest.findFirst({
      where: {
        organizationId: request.organizationId,
        propertyId: request.propertyId,
        developmentMode: { in: ['STANDALONE_API', 'PMS_CONNECTED'] },
        status: { notIn: ['REJECTED', 'CANCELLED'] },
      },
      orderBy: { createdAt: 'desc' },
      select: { developmentMode: true },
    });
    const isWebsiteRequest = metadataString(request.metadata, 'source') === 'custom_website_addon';
    const inferredTarget =
      metadataString(request.metadata, 'domainTarget') ??
      (isWebsiteRequest && customWebsite?.developmentMode === 'STANDALONE_API'
        ? 'STANDALONE_API'
        : isWebsiteRequest && customWebsite
          ? 'LODGECORE_WEBSITE'
          : 'BOOKING_ENGINE');
    const target =
      selectedTarget && ['STANDALONE_API', 'LODGECORE_WEBSITE', 'BOOKING_ENGINE'].includes(selectedTarget)
        ? selectedTarget
        : inferredTarget;
    const origins = domainOrigins(request.domain);

    if (target === 'STANDALONE_API') {
      if (!customWebsite || customWebsite.developmentMode !== 'STANDALONE_API') {
        throw new Error('The customer does not have an active Standalone API website addon.');
      }
      const integration =
        (await prisma.propertyIntegration.findFirst({
          where: { organizationId: request.organizationId, propertyId: request.propertyId, provider: 'CUSTOM_WEBSITE' },
          select: { id: true },
        })) ??
        (await prisma.propertyIntegration.create({
          data: {
            organizationId: request.organizationId,
            propertyId: request.propertyId,
            name: 'Standalone website API',
            provider: 'CUSTOM_WEBSITE',
            status: 'ACTIVE',
          },
          select: { id: true },
        }));
      const key = await prisma.publishableKey.findFirst({
        where: { integrationId: integration.id, environment: 'LIVE', status: 'ACTIVE' },
        select: { id: true },
      });
      if (key) {
        await prisma.publishableKey.update({ where: { id: key.id }, data: { allowedOrigins: origins } });
      } else {
        await prisma.publishableKey.create({
          data: {
            integrationId: integration.id,
            key: createPublishableKey(),
            environment: 'LIVE',
            status: 'ACTIVE',
            allowedOrigins: origins,
          },
        });
      }
    } else if (target === 'LODGECORE_WEBSITE') {
      if (!customWebsite || customWebsite.developmentMode !== 'PMS_CONNECTED') {
        throw new Error('The customer does not have an active LodgeCore website addon.');
      }
      const property = await prisma.property.findUnique({ where: { id: request.propertyId }, select: { name: true } });
      if (!property) throw new Error('Property not found for website configuration.');
      const project = await prisma.websiteProject.findFirst({
        where: { organizationId: request.organizationId, propertyId: request.propertyId },
        select: { id: true },
      });
      const token = `lodgecore-website-${crypto.randomBytes(24).toString('hex')}`;
      if (project) {
        await prisma.websiteProject.update({
          where: { id: project.id },
          data: { customDomain: request.domain, customDomainVerificationToken: token, customDomainVerifiedAt: null },
        });
      } else {
        await prisma.websiteProject.create({
          data: {
            organizationId: request.organizationId,
            propertyId: request.propertyId,
            name: `${property.name} website`,
            status: 'DRAFT',
            customDomain: request.domain,
            customDomainVerificationToken: token,
          },
        });
      }
    } else {
      const bookingEntitlement = await prisma.entitlement.findFirst({
        where: {
          organizationId: request.organizationId,
          productCode: {
            in: [
              'ADDON_BOOKING_ENGINE',
              'MODULE_SPA_ONLINE_BOOKING',
              'ADDON_HOTEL_SPA_PRO',
              'ADDON_HOTEL_SPA_BUSINESS',
              'ADDON_HOTEL_SPA_ENTERPRISE',
            ],
          },
          status: 'ACTIVE',
          OR: [{ propertyId: request.propertyId }, { propertyId: null }],
        },
        select: { id: true },
      });
      if (!bookingEntitlement) {
        throw new Error('The customer does not have an active Booking Engine or Spa Online Booking entitlement.');
      }
      const existingSite = await prisma.bookingSite.findUnique({
        where: { propertyId: request.propertyId },
        select: { id: true, customDomain: true, verificationToken: true },
      });
      if (existingSite) {
        const keepToken =
          existingSite.customDomain === request.domain && existingSite.verificationToken
            ? existingSite.verificationToken
            : `lodgecore-booking-${crypto.randomUUID()}`;
        await prisma.bookingSite.update({
          where: { id: existingSite.id },
          data: {
            customDomain: request.domain,
            domainStatus: existingSite.customDomain === request.domain ? undefined : 'PENDING',
            verificationToken: keepToken,
            verifiedAt: existingSite.customDomain === request.domain ? undefined : null,
            status: 'PUBLISHED',
          },
        });
      } else {
        const property = await prisma.property.findUnique({
          where: { id: request.propertyId },
          select: {
            name: true,
            code: true,
            organization: { select: { slug: true } },
            bookingEngineConfig: { select: { publicSlug: true } },
          },
        });
        const baseSlug =
          property?.bookingEngineConfig?.publicSlug ||
          property?.organization?.slug ||
          (property?.name || property?.code || request.propertyId)
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 50) ||
          'spa';
        await prisma.bookingSite.create({
          data: {
            organizationId: request.organizationId,
            propertyId: request.propertyId,
            publicSlug: baseSlug,
            siteName: property?.name || 'Spa & Wellness Portal',
            status: 'PUBLISHED',
            customDomain: request.domain,
            domainStatus: 'PENDING',
            verificationToken: `lodgecore-booking-${crypto.randomUUID()}`,
            verifiedAt: null,
          },
        });
      }
    }

    const existingMetadata = metadataObject(request.metadata);
    await prisma.customDomainRequest.update({
      where: { id },
      data: {
        status: 'ACTIVE',
        activatedAt: new Date(),
        reviewedBy: admin.email,
        metadata: {
          ...existingMetadata,
          domainTarget: target,
          configuredAt: new Date().toISOString(),
        },
      },
    });
    revalidatePath('/hq/custom-domains');
    revalidatePath(`/portal/settings/booking-engine/${request.propertyId}`);
    return {
      ok: true,
      message: `Provisioned ${request.domain}. Point DNS to AWS EC2, issue Certbot SSL + reload Nginx, then click Verify DNS & Go Live.`,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Activation failed' };
  }
}

export async function verifyAndGoLiveCustomDomain(id: string): Promise<Result> {
  try {
    const admin = await requireHQAdmin();
    const request = await prisma.customDomainRequest.findUnique({
      where: { id },
      select: { id: true, organizationId: true, propertyId: true, domain: true, status: true, metadata: true },
    });
    if (!request) throw new Error('Domain request not found.');

    const site = await prisma.bookingSite.findUnique({
      where: { propertyId: request.propertyId },
      select: { id: true, customDomain: true, verificationToken: true },
    });
    if (!site || !site.customDomain || !site.verificationToken) {
      throw new Error('Booking site DNS token has not been generated yet. Provision the domain first.');
    }

    const records = await dns.resolveTxt(site.customDomain).catch(() => []);
    const matched = records.some((chunk) => chunk.join('').includes(site.verificationToken!));
    if (!matched) {
      throw new Error(
        `TXT record "${site.verificationToken}" not found yet on ${site.customDomain}. DNS propagation can take a few minutes.`,
      );
    }

    const now = new Date();
    await prisma.bookingSite.update({
      where: { id: site.id },
      data: {
        domainStatus: 'ACTIVE',
        verifiedAt: now,
        status: 'PUBLISHED',
      },
    });

    const existingMetadata = metadataObject(request.metadata);
    await prisma.customDomainRequest.update({
      where: { id: request.id },
      data: {
        status: 'ACTIVE',
        activatedAt: request.status === 'ACTIVE' ? undefined : now,
        reviewedBy: admin.email,
        metadata: {
          ...existingMetadata,
          verifiedAt: now.toISOString(),
          verifiedBy: admin.email,
        },
      },
    });

    revalidatePath('/hq/custom-domains');
    revalidatePath(`/portal/settings/booking-engine/${request.propertyId}`);
    return {
      ok: true,
      message: `${site.customDomain} DNS verified and marked LIVE.`,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'DNS verification failed' };
  }
}

export async function markDomainLiveOverride(id: string): Promise<Result> {
  try {
    const admin = await requireHQAdmin();
    const request = await prisma.customDomainRequest.findUnique({
      where: { id },
      select: { id: true, propertyId: true, domain: true, status: true, metadata: true },
    });
    if (!request) throw new Error('Domain request not found.');

    const site = await prisma.bookingSite.findUnique({
      where: { propertyId: request.propertyId },
      select: { id: true },
    });
    if (!site) throw new Error('Booking site record not found. Provision the domain first.');

    const now = new Date();
    await prisma.bookingSite.update({
      where: { id: site.id },
      data: {
        customDomain: request.domain,
        domainStatus: 'ACTIVE',
        verifiedAt: now,
        status: 'PUBLISHED',
      },
    });

    const existingMetadata = metadataObject(request.metadata);
    await prisma.customDomainRequest.update({
      where: { id: request.id },
      data: {
        status: 'ACTIVE',
        activatedAt: request.status === 'ACTIVE' ? undefined : now,
        reviewedBy: admin.email,
        metadata: {
          ...existingMetadata,
          verifiedAt: now.toISOString(),
          verifiedBy: admin.email,
          manualLiveOverride: true,
        },
      },
    });

    revalidatePath('/hq/custom-domains');
    revalidatePath(`/portal/settings/booking-engine/${request.propertyId}`);
    return { ok: true, message: `${request.domain} marked LIVE for the customer.` };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Could not mark domain live' };
  }
}
