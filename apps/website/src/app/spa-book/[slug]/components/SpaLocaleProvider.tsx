'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';

export type SpaLocale = 'en' | 'fr' | 'ar' | 'es';

const DICTIONARY: Record<SpaLocale, Record<string, string>> = {
  en: {
    home: 'Home',
    services: 'Services',
    book: 'Book',
    shop: 'Shop',
    bookings: 'Bookings',
    consult: 'Consult',
    profile: 'Profile',
    bookNow: 'Book your appointment',
  },
  fr: {
    home: 'Accueil',
    services: 'Services',
    book: 'Réserver',
    shop: 'Boutique',
    bookings: 'Rendez-vous',
    consult: 'Consulter',
    profile: 'Profil',
    bookNow: 'Réserver votre rendez-vous',
  },
  ar: {
    home: 'الرئيسية',
    services: 'الخدمات',
    book: 'احجز',
    shop: 'المتجر',
    bookings: 'حجوزاتي',
    consult: 'استشارة',
    profile: 'حسابي',
    bookNow: 'احجز موعدك الآن',
  },
  es: {
    home: 'Inicio',
    services: 'Servicios',
    book: 'Reservar',
    shop: 'Tienda',
    bookings: 'Reservas',
    consult: 'Consulta',
    profile: 'Perfil',
    bookNow: 'Reserva tu cita',
  },
};

type SpaLocaleContextValue = {
  locale: SpaLocale;
  setLocale: (l: SpaLocale) => void;
  t: (key: string) => string;
  dir: 'ltr' | 'rtl';
};

const SpaLocaleContext = createContext<SpaLocaleContextValue>({
  locale: 'en',
  setLocale: () => {},
  t: (k) => DICTIONARY.en[k] ?? k,
  dir: 'ltr',
});

const STORAGE_KEY = 'lodgecore_spa_locale';

export function SpaLocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<SpaLocale>('en');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as SpaLocale | null;
      if (saved && saved in DICTIONARY) {
        setLocaleState(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const setLocale = (next: SpaLocale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const dir: 'ltr' | 'rtl' = locale === 'ar' ? 'rtl' : 'ltr';

  return (
    <SpaLocaleContext.Provider
      value={{
        locale,
        setLocale,
        t: (key) => DICTIONARY[locale][key] ?? DICTIONARY.en[key] ?? key,
        dir,
      }}
    >
      <div dir={dir} className="contents">
        {children}
      </div>
    </SpaLocaleContext.Provider>
  );
}

export function useSpaLocale() {
  return useContext(SpaLocaleContext);
}

export function SpaLanguageSwitcher({ className = '' }: { className?: string }) {
  const { locale, setLocale } = useSpaLocale();
  return (
    <select
      aria-label="Language"
      value={locale}
      onChange={(e) => setLocale(e.target.value as SpaLocale)}
      className={`rounded-full border border-[color:var(--line-strong)] bg-[color:var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ink)] outline-none ${className}`}
    >
      <option value="en">EN</option>
      <option value="fr">FR</option>
      <option value="ar">AR</option>
      <option value="es">ES</option>
    </select>
  );
}
