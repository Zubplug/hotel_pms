'use client';

import { useEffect, useRef } from 'react';
import {
  loadTerminalHardwareConfig,
  type TerminalScannerConfig,
} from '@/lib/spa/terminal-hardware';

export interface BarcodeScanMeta {
  code: string;
  length: number;
  avgIntervalMs: number;
  durationMs: number;
  scannedAt: number;
}

interface UseBarcodeScannerOptions {
  /** Called whenever a physical HID barcode scanner completes a scan burst. */
  onScan: (code: string, meta: BarcodeScanMeta) => void;
  /** Optional override config (e.g. live testing on the settings page). */
  configOverride?: TerminalScannerConfig;
  /** Disable temporarily (e.g. while a payment modal is busy). */
  paused?: boolean;
}

/**
 * Listens globally for fast keystroke bursts from USB/Bluetooth HID barcode scanners.
 * Works 100% offline with zero drivers and does not interfere with normal typing.
 */
export function useBarcodeScanner({
  onScan,
  configOverride,
  paused = false,
}: UseBarcodeScannerOptions) {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const configOverrideRef = useRef(configOverride);
  configOverrideRef.current = configOverride;

  useEffect(() => {
    if (paused || typeof window === 'undefined') return;

    let buffer = '';
    let firstTs = 0;
    let lastTs = 0;
    let resetTimer: ReturnType<typeof setTimeout> | null = null;

    const reset = () => {
      buffer = '';
      firstTs = 0;
      lastTs = 0;
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
    };

    const getConfig = (): TerminalScannerConfig =>
      configOverrideRef.current ?? loadTerminalHardwareConfig().scanner;

    const onKeyDown = (e: KeyboardEvent) => {
      const cfg = getConfig();
      if (!cfg.enabled) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const now = performance.now();
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const isTerminator =
        e.key === cfg.suffix || (cfg.suffix === 'Enter' && e.key === 'Enter');

      if (isTerminator) {
        if (buffer.length >= cfg.minLength && lastTs > 0) {
          const durationMs = Math.max(1, Math.round(lastTs - firstTs));
          const intervals = Math.max(1, buffer.length - 1);
          const avgIntervalMs = Math.round(durationMs / intervals);
          const isFastBurst = avgIntervalMs <= cfg.maxIntervalMs;

          // If the user is typing inside an input field, only intercept when
          // the burst speed clearly matches a hardware scanner.
          if (!isEditable || isFastBurst) {
            const code = buffer.trim();
            if (code.length >= cfg.minLength) {
              e.preventDefault();
              e.stopPropagation();
              onScanRef.current(code, {
                code,
                length: code.length,
                avgIntervalMs,
                durationMs,
                scannedAt: Date.now(),
              });
            }
          }
        }
        reset();
        return;
      }

      if (e.key.length !== 1) return;

      if (lastTs > 0 && now - lastTs > Math.max(cfg.maxIntervalMs * 2, 120)) {
        // Gap too long — start a fresh candidate sequence.
        buffer = '';
        firstTs = 0;
      }

      if (!buffer) {
        firstTs = now;
      }
      buffer += e.key;
      lastTs = now;

      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(reset, Math.max(cfg.maxIntervalMs * 3, 220));
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      reset();
    };
  }, [paused]);
}
