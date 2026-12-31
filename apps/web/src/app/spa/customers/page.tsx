'use client';

import React from 'react';
import { useSpaShellRoutes } from '@/lib/spa/useSpaShellRoutes';
import { SpaCustomer360View } from '@/components/spa/customers/SpaCustomer360View';

export default function SpaCustomersPage() {
  const routes = useSpaShellRoutes();
  return (
    <SpaCustomer360View
      mode="ADMIN"
      registerHref={routes.ordersHref}
      bookHref={routes.calendarHref}
    />
  );
}
