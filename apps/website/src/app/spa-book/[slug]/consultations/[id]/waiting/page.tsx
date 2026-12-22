'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

export default function ConsultationWaitingPage() {
  const params = useParams<{ slug: string; id: string }>();
  const slug = params.slug;
  const id = params.id;
  const [status, setStatus] = useState<string>('SCHEDULED');

  useEffect(() => {
    const load = async () => {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/consultations/${id}/join-token`, { method: 'POST' });
      if (res.ok) setStatus('WAITING');
    };
    load();
  }, [slug, id]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center">
      <h1 className="text-2xl font-semibold mb-2">Waiting for your consultant</h1>
      <p className="text-muted-foreground mb-4">Status: {status}</p>
      <a href={`/spa-book/${slug}/consultations/${id}/room`} className="px-4 py-2 rounded bg-primary text-primary-foreground">Enter chat</a>
    </div>
  );
}