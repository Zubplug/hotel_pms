"use client";

import { useCallback, useEffect, useState } from "react";
import type { PortalData } from "./types";

export function useSpaPortalSession(slug: string, locationCode: string) {
  const [portalData, setPortalData] = useState<PortalData | null>(null);
  const [portalLoading, setPortalLoading] = useState(true);

  const loadPortal = useCallback(async () => {
    setPortalLoading(true);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/portal?location=${encodeURIComponent(locationCode)}`,
      );
      if (!res.ok) {
        setPortalData(null);
        return;
      }
      const json: PortalData = await res.json();
      setPortalData(json);
    } catch {
      setPortalData(null);
    } finally {
      setPortalLoading(false);
    }
  }, [slug, locationCode]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  return { portalData, portalLoading, refreshPortal: loadPortal };
}
