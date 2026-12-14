import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLodgeCoreEmailConfig, resolvePortalOrigin } from './lodgecore-sender';

test('resolveLodgeCoreEmailConfig prefers LODGECORE_FROM_EMAIL over RESEND_FROM_EMAIL', () => {
  const prevKey = process.env.RESEND_API_KEY;
  const prevLodge = process.env.LODGECORE_FROM_EMAIL;
  const prevResend = process.env.RESEND_FROM_EMAIL;
  try {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.LODGECORE_FROM_EMAIL = 'Lodgecore@restorehopecdf.org';
    process.env.RESEND_FROM_EMAIL = 'reservation@stanzelgrandresort.org';
    const config = resolveLodgeCoreEmailConfig();
    assert.equal(config.from, 'Lodgecore@restorehopecdf.org');

    delete process.env.LODGECORE_FROM_EMAIL;
    const fallback = resolveLodgeCoreEmailConfig();
    assert.equal(fallback.from, 'reservation@stanzelgrandresort.org');
  } finally {
    process.env.RESEND_API_KEY = prevKey;
    process.env.LODGECORE_FROM_EMAIL = prevLodge;
    process.env.RESEND_FROM_EMAIL = prevResend;
  }
});

test('resolvePortalOrigin prefers configured public website URL over internal headers', () => {
  const prevWebsite = process.env.WEBSITE_URL;
  const prevPublicWebsite = process.env.NEXT_PUBLIC_WEBSITE_URL;
  const prevSite = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    delete process.env.WEBSITE_URL;
    delete process.env.NEXT_PUBLIC_WEBSITE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = 'https://lodgecore.zubplug.com.ng/';

    const origin = resolvePortalOrigin({
      headers: new Headers({ host: '20c0779be866:3000', 'x-forwarded-proto': 'https' }),
    });
    assert.equal(origin, 'https://lodgecore.zubplug.com.ng');

    delete process.env.NEXT_PUBLIC_SITE_URL;
    const forwardedOrigin = resolvePortalOrigin({
      headers: new Headers({ 'x-forwarded-host': 'lodgecore.zubplug.com.ng', 'x-forwarded-proto': 'https' }),
    });
    assert.equal(forwardedOrigin, 'https://lodgecore.zubplug.com.ng');
  } finally {
    process.env.WEBSITE_URL = prevWebsite;
    process.env.NEXT_PUBLIC_WEBSITE_URL = prevPublicWebsite;
    process.env.NEXT_PUBLIC_SITE_URL = prevSite;
  }
});
