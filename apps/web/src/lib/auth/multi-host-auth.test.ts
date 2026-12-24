import { describe, expect, it } from 'vitest';
import {
  getAppSurfaceBrand,
  getRequestHostname,
  isHotelOnlyApiPath,
  isHotelOnlyUiPath,
  isSpaHostname,
  resolveRoleLandingPath,
  resolveTrustedRequestOrigin,
} from '@/lib/domain-brand';

describe('Three-domain routing & host isolation helpers', () => {
  it('recognizes spa.zubplug.com.ng vs pms.zubplug.com.ng accurately', () => {
    expect(isSpaHostname('spa.zubplug.com.ng')).toBe(true);
    expect(isSpaHostname('SPA.ZUBPLUG.COM.NG:443')).toBe(true);
    expect(isSpaHostname('spa.localhost')).toBe(true);
    expect(isSpaHostname('pms.zubplug.com.ng')).toBe(false);
    expect(isSpaHostname('lodgecore.zubplug.com.ng')).toBe(false);
  });

  it('extracts normalized hostnames from x-forwarded-host and host headers', () => {
    expect(
      getRequestHostname(
        new Headers({
          'x-forwarded-host': 'spa.zubplug.com.ng, internal-proxy',
          host: 'localhost:3000',
        }),
      ),
    ).toBe('spa.zubplug.com.ng');

    expect(
      getRequestHostname(
        new Headers({
          host: 'pms.zubplug.com.ng:443',
        }),
      ),
    ).toBe('pms.zubplug.com.ng');
  });

  it('resolves trusted origins per domain and rejects spoofed Host headers', () => {
    const spaHeaders = new Headers({
      'x-forwarded-host': 'spa.zubplug.com.ng',
      'x-forwarded-proto': 'https',
    });
    const pmsHeaders = new Headers({
      'x-forwarded-host': 'pms.zubplug.com.ng',
      'x-forwarded-proto': 'https',
    });
    const spoofedHeaders = new Headers({
      'x-forwarded-host': 'evil-phishing.example.com',
      'x-forwarded-proto': 'https',
    });

    expect(resolveTrustedRequestOrigin(spaHeaders)).toBe('https://spa.zubplug.com.ng');
    expect(resolveTrustedRequestOrigin(pmsHeaders)).toBe('https://pms.zubplug.com.ng');
    expect(resolveTrustedRequestOrigin(spoofedHeaders)).toBe('https://pms.zubplug.com.ng');
    expect(getAppSurfaceBrand(spaHeaders)).toBe('SPA');
    expect(getAppSurfaceBrand(pmsHeaders)).toBe('PMS');
  });

  it('scopes role landing pages strictly to Spa on spa.zubplug.com.ng while preserving PMS routing', () => {
    expect(
      resolveRoleLandingPath({
        role: 'SPA_RECEPTIONIST',
        capabilities: ['ACCESS_SPA'],
        isSpaDomain: true,
      }),
    ).toBe('/spa-desk');
    expect(
      resolveRoleLandingPath({
        role: 'SPA_CASHIER',
        capabilities: ['ACCESS_SPA'],
        isSpaDomain: true,
      }),
    ).toBe('/spa-pos');
    expect(
      resolveRoleLandingPath({
        role: 'SPA_THERAPIST',
        capabilities: ['ACCESS_SPA'],
        isSpaDomain: true,
      }),
    ).toBe('/spa/my-schedule');
    expect(
      resolveRoleLandingPath({
        role: 'SPA_STOCK_KEEPER',
        capabilities: ['ACCESS_SPA'],
        isSpaDomain: true,
      }),
    ).toBe('/spa/inventory');
    expect(
      resolveRoleLandingPath({
        role: 'SUPER_ADMIN',
        capabilities: ['ACCESS_SPA', 'ACCESS_FRONT_DESK', 'ACCESS_MANAGEMENT'],
        isLodgeCoreAdmin: true,
        isSpaDomain: true,
      }),
    ).toBe('/spa');

    // On PMS domain, existing hotel + hybrid roles preserve exact behavior
    expect(
      resolveRoleLandingPath({
        role: 'RECEPTIONIST',
        capabilities: ['ACCESS_FRONT_DESK'],
        isSpaDomain: false,
      }),
    ).toBe('/frontdesk');
    expect(
      resolveRoleLandingPath({
        role: 'SUPER_ADMIN',
        capabilities: ['ACCESS_FRONT_DESK', 'ACCESS_SPA', 'ACCESS_MANAGEMENT'],
        isSpaDomain: false,
      }),
    ).toBe('/management');
    expect(
      resolveRoleLandingPath({
        role: 'SUPER_ADMIN',
        capabilities: ['ACCESS_SPA'],
        isSpaDomain: false,
      }),
    ).toBe('/spa');
    expect(
      resolveRoleLandingPath({
        role: 'ACCOUNTANT',
        capabilities: ['ACCESS_ACCOUNTING'],
        isSpaDomain: false,
      }),
    ).toBeNull();
  });

  it('blocks hotel-only UI and API routes on spa domain while keeping Spa, POS, Inventory, Auth and Desktop APIs intact', () => {
    expect(isHotelOnlyUiPath('/frontdesk')).toBe(true);
    expect(isHotelOnlyUiPath('/night-audit/city-ledger')).toBe(true);
    expect(isHotelOnlyUiPath('/management')).toBe(true);
    expect(isHotelOnlyUiPath('/housekeeping')).toBe(true);
    expect(isHotelOnlyUiPath('/fnb/dashboard')).toBe(true);
    expect(isHotelOnlyUiPath('/hq')).toBe(true);
    expect(isHotelOnlyUiPath('/spa')).toBe(false);
    expect(isHotelOnlyUiPath('/spa/pos')).toBe(false);
    expect(isHotelOnlyUiPath('/spa-desk')).toBe(false);
    expect(isHotelOnlyUiPath('/spa-pos')).toBe(false);
    expect(isHotelOnlyUiPath('/login')).toBe(false);
    expect(isHotelOnlyUiPath('/forgot-password')).toBe(false);
    expect(isHotelOnlyUiPath('/reset-password/token-123')).toBe(false);
    expect(isHotelOnlyUiPath('/employee/invite/token-123')).toBe(false);

    expect(isHotelOnlyApiPath('/api/hq/organizations')).toBe(true);
    expect(isHotelOnlyApiPath('/api/v1/night-audit/run')).toBe(true);
    expect(isHotelOnlyApiPath('/api/v1/housekeeping/tasks')).toBe(true);
    expect(isHotelOnlyApiPath('/api/commerce/storefront')).toBe(true);
    expect(isHotelOnlyApiPath('/api/v1/spa/appointments')).toBe(false);
    expect(isHotelOnlyApiPath('/api/v1/pos/orders')).toBe(false);
    expect(isHotelOnlyApiPath('/api/v1/inventory/items')).toBe(false);
    expect(isHotelOnlyApiPath('/api/auth/session')).toBe(false);
    expect(isHotelOnlyApiPath('/api/desktop-update/LodgeCore.update.json')).toBe(false);
    expect(isHotelOnlyApiPath('/api/v1/billing/webhook')).toBe(false);
  });
});
