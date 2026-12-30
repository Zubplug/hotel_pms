import React from 'react';
import { SpaLocaleProvider } from './components/SpaLocaleProvider';

export default function SpaBookSlugLayout({ children }: { children: React.ReactNode }) {
  return <SpaLocaleProvider>{children}</SpaLocaleProvider>;
}
