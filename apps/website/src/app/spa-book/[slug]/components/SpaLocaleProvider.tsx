'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  isValidSpaLocale,
  SPA_LOCALE_COOKIE,
  SPA_LOCALES,
  SPA_TRANSLATIONS,
  type SpaLocale,
  type SpaTranslationKey,
} from '@/lib/spa-i18n';
import { SpaPortalSelect } from './SpaPortalSelect';

export type { SpaLocale, SpaTranslationKey };

type SpaLocaleContextValue = {
  locale: SpaLocale;
  setLocale: (l: SpaLocale) => void;
  t: (key: SpaTranslationKey) => string;
  dir: 'ltr' | 'rtl';
};

const SpaLocaleContext = createContext<SpaLocaleContextValue>({
  locale: 'en',
  setLocale: () => {},
  t: (k) => SPA_TRANSLATIONS.en[k],
  dir: 'ltr',
});

const STORAGE_KEY = 'lodgecore_spa_locale';

export function SpaLocaleProvider({
  initialLocale = 'en',
  children,
}: {
  initialLocale?: SpaLocale;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<SpaLocale>(initialLocale);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (isValidSpaLocale(saved) && saved !== locale) {
        setLocaleState(saved);
      }
    } catch {
      // ignore storage errors
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const dir: 'ltr' | 'rtl' = locale === 'ar' ? 'rtl' : 'ltr';
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.documentElement.dir = dir;
    }
  }, [locale]);

  const setLocale = (next: SpaLocale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      document.cookie = `${SPA_LOCALE_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
      // ignore storage/cookie errors
    }
  };

  const dir: 'ltr' | 'rtl' = locale === 'ar' ? 'rtl' : 'ltr';

  return (
    <SpaLocaleContext.Provider
      value={{
        locale,
        setLocale,
        t: (key) => SPA_TRANSLATIONS[locale][key] ?? SPA_TRANSLATIONS.en[key],
        dir,
      }}
    >
      <div dir={dir} lang={locale} className="contents">
        {children}
      </div>
    </SpaLocaleContext.Provider>
  );
}

export function useSpaLocale() {
  return useContext(SpaLocaleContext);
}

export function SpaLanguageSwitcher({ className = '' }: { className?: string }) {
  const { locale, setLocale, t } = useSpaLocale();
  return (
    <div className={`w-28 ${className}`}>
      <SpaPortalSelect
        size="xs"
        value={locale}
        searchable={false}
        onValueChange={(v) => setLocale(v as SpaLocale)}
        aria-label={t('language')}
        className="rounded-full"
        options={SPA_LOCALES.map((opt) => ({ value: opt.code, label: opt.label }))}
      />
    </div>
  );
}
