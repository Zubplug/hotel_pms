'use client';

import React from 'react';
import { SpaCustomer360View } from '@/components/spa/customers/SpaCustomer360View';

export default function SpaPosCustomersPage() {
  return (
    <SpaCustomer360View
      mode="POS"
      registerHref="/spa-pos/register"
      bookHref="/spa-pos/appointments"
    />
  );
}
