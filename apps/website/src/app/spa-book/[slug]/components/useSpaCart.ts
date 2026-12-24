"use client";

import { useCallback, useEffect, useState } from "react";
import type { StorefrontCartLine } from "./types";

function storageKey(slug: string, locationCode: string) {
  return `lodgecore-spa-cart:${slug}:${locationCode || "default"}`;
}

export function useSpaCart(slug: string, locationCode: string) {
  const [cart, setCart] = useState<StorefrontCartLine[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const key = storageKey(slug, locationCode);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setCart(parsed);
      }
    } catch {
      // Ignore storage errors in private browsing.
    } finally {
      setHydrated(true);
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key !== key) return;
      try {
        const parsed = e.newValue ? JSON.parse(e.newValue) : [];
        if (Array.isArray(parsed)) setCart(parsed);
      } catch {
        // Ignore malformed cross-tab data.
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors.
    }
  }, [cart, hydrated, key]);

  const addToCart = useCallback((line: Omit<StorefrontCartLine, "quantity">, qty = 1) => {
    const safeQty = Math.max(1, Math.floor(qty));
    setCart((prev) => {
      const existing = prev.find((c) => c.type === line.type && c.id === line.id);
      if (existing) {
        const nextQty = line.maxQty
          ? Math.min(line.maxQty, existing.quantity + safeQty)
          : existing.quantity + safeQty;
        return prev.map((c) =>
          c.type === line.type && c.id === line.id ? { ...c, ...line, quantity: nextQty } : c,
        );
      }
      const initialQty = line.maxQty ? Math.min(line.maxQty, safeQty) : safeQty;
      if (initialQty <= 0) return prev;
      return [...prev, { ...line, quantity: initialQty }];
    });
  }, []);

  const decCartLine = useCallback((type: StorefrontCartLine["type"], id: string) => {
    setCart((prev) =>
      prev
        .map((c) => (c.type === type && c.id === id ? { ...c, quantity: c.quantity - 1 } : c))
        .filter((c) => c.quantity > 0),
    );
  }, []);

  const removeCartLine = useCallback((type: StorefrontCartLine["type"], id: string) => {
    setCart((prev) => prev.filter((c) => !(c.type === type && c.id === id)));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage errors.
    }
  }, [key]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

  return {
    cart,
    cartCount,
    cartSubtotal,
    hydrated,
    addToCart,
    decCartLine,
    removeCartLine,
    clearCart,
  };
}
