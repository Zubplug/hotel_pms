import React from 'react';
import { cookies, headers } from 'next/headers';
import { resolveInitialSpaLocale, SPA_LOCALE_COOKIE } from '@/lib/spa-i18n';
import { detectVisitorCountryFromHeaders } from '@/lib/visitor-country';
import { SpaLocaleProvider } from './components/SpaLocaleProvider';

export default async function SpaBookSlugLayout({ children }: { children: React.ReactNode }) {
  let initialLocale: 'en' | 'fr' | 'ar' | 'es' = 'en';
  try {
    const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
    initialLocale = resolveInitialSpaLocale({
      cookieLocale: cookieStore.get(SPA_LOCALE_COOKIE)?.value ?? null,
      acceptLanguage: headerStore.get('accept-language'),
      countryIso2: detectVisitorCountryFromHeaders(headerStore),
    });
  } catch {
    initialLocale = 'en';
  }
  return <SpaLocaleProvider initialLocale={initialLocale}>{children}</SpaLocaleProvider>;
}
