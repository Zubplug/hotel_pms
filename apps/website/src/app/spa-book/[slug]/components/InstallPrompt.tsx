"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { IconDownload, IconLeaf, IconX } from "./Icons";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const INSTALLED_KEY = "lodgecore-spa-app-installed";
const DISMISSED_KEY = "lodgecore-spa-install-dismissed";
const DISMISS_DAYS = 7;
const AUTO_SHOW_DELAY_MS = 1800;
const MANUAL_SHOW_DELAY_MS = 6000;

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage may be blocked in private mode. The prompt still works for this visit.
  }
}

function isStandaloneDisplay() {
  return ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].some((mode) => {
    try {
      return window.matchMedia(`(display-mode: ${mode})`).matches;
    } catch {
      return false;
    }
  });
}

function isAppInstalled() {
  if (typeof window === "undefined") return true;
  if (readStorage(INSTALLED_KEY) === "1") return true;
  if (isStandaloneDisplay()) return true;
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof document !== "undefined" && document.referrer.startsWith("android-app://")) return true;
  return false;
}

function isMobileDevice() {
  if (typeof navigator === "undefined") return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(navigator.userAgent);
}

function isIosDevice() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function wasDismissedRecently() {
  const raw = readStorage(DISMISSED_KEY);
  if (!raw) return false;
  const at = Number(raw);
  if (!Number.isFinite(at)) return false;
  return Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
}

export function InstallPrompt({
  slug,
  displaySpaName,
  logoUrl,
}: {
  slug: string;
  displaySpaName: string;
  logoUrl?: string | null;
}) {
  const [visible, setVisible] = useState(false);
  const [ios, setIos] = useState(false);
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const deferredRef = useRef<BeforeInstallPromptEvent | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const markInstalled = useCallback(() => {
    writeStorage(INSTALLED_KEY, "1");
    clearTimer();
    deferredRef.current = null;
    setVisible(false);
  }, [clearTimer]);

  const dismiss = useCallback(() => {
    writeStorage(DISMISSED_KEY, String(Date.now()));
    clearTimer();
    setVisible(false);
  }, [clearTimer]);

  const scheduleShow = useCallback(
    (delay: number) => {
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (isAppInstalled()) return;
        if (wasDismissedRecently()) return;
        setVisible(true);
      }, delay);
    },
    [clearTimer],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Register the pass-through service worker with a scope that covers the
    // actual browser URL (root "/" on custom domains, or "/spa-book/{slug}" on platform hosts).
    if ("serviceWorker" in navigator) {
      const encodedSlug = encodeURIComponent(slug);
      const basePath = `/spa-book/${encodedSlug}`;
      const isCustomRoot = !window.location.pathname.startsWith("/spa-book/");
      const swUrl = isCustomRoot ? `${basePath}/sw?root=1` : `${basePath}/sw`;
      const scope = isCustomRoot ? "/" : basePath;
      navigator.serviceWorker.register(swUrl, { scope, updateViaCache: "none" }).catch(() => {
        // Installation still works on browsers that do not need a service worker.
      });
    }

    if (isAppInstalled() || !isMobileDevice() || wasDismissedRecently()) return;

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      if (isAppInstalled()) return;
      deferredRef.current = event as BeforeInstallPromptEvent;
      setIos(false);
      setManual(false);
      scheduleShow(AUTO_SHOW_DELAY_MS);
    };

    const onAppInstalled = () => {
      markInstalled();
    };

    const onDisplayModeChange = () => {
      if (isStandaloneDisplay()) markInstalled();
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    let displayModeList: MediaQueryList | null = null;
    let onModeChange: (() => void) | null = null;
    try {
      displayModeList = window.matchMedia("(display-mode: standalone)");
      onModeChange = () => {
        if (displayModeList?.matches) markInstalled();
      };
      displayModeList.addEventListener?.("change", onModeChange);
    } catch {
      displayModeList = null;
    }

    // iOS Safari does not fire beforeinstallprompt, so show the Add to Home Screen guide.
    let manualTimer: number | null = null;
    if (isIosDevice()) {
      setIos(true);
      scheduleShow(AUTO_SHOW_DELAY_MS + 600);
    } else {
      // Chrome can delay beforeinstallprompt until the visitor engages. If it
      // has not arrived shortly after load, show the manual install steps.
      manualTimer = window.setTimeout(() => {
        manualTimer = null;
        if (deferredRef.current) return;
        if (isAppInstalled() || wasDismissedRecently()) return;
        setManual(true);
        setVisible(true);
      }, MANUAL_SHOW_DELAY_MS);
    }

    return () => {
      if (manualTimer != null) window.clearTimeout(manualTimer);
      clearTimer();
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      if (displayModeList && onModeChange) {
        displayModeList.removeEventListener?.("change", onModeChange);
      }
    };
  }, [slug, clearTimer, markInstalled, scheduleShow]);

  const handleInstall = useCallback(async () => {
    // Check again right before install, in case the app was installed in another tab.
    if (isAppInstalled()) {
      markInstalled();
      return;
    }
    const promptEvent = deferredRef.current;
    if (!promptEvent) {
      setManual(true);
      setVisible(true);
      return;
    }
    setBusy(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      deferredRef.current = null;
      if (choice.outcome === "accepted") {
        markInstalled();
      } else {
        dismiss();
      }
    } catch {
      dismiss();
    } finally {
      setBusy(false);
    }
  }, [dismiss, markInstalled]);

  if (!visible) return null;

  return (
    <div
      className="spa-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spa-install-title"
      onClick={dismiss}
    >
      <div
        className="spa-sheet-panel space-y-4 p-5 sm:p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {logoUrl && !logoFailed ? (
              <img
                src={logoUrl}
                alt={displaySpaName}
                className="h-12 w-12 shrink-0 rounded-2xl object-cover ring-1 ring-[color:var(--line)]"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm"
                style={{ background: "linear-gradient(135deg, #14261f 0%, var(--brand-deep) 100%)" }}
              >
                <IconLeaf className="h-6 w-6 text-[#ead8b5]" />
              </span>
            )}
            <div className="min-w-0">
              <span className="spa-eyebrow text-[color:var(--champagne)]">Mobile app</span>
              <h2
                id="spa-install-title"
                className="spa-display mt-0.5 text-xl font-semibold leading-tight text-[color:var(--ink)] sm:text-2xl"
              >
                Install {displaySpaName}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Close install prompt"
            className="spa-icon-button shrink-0"
          >
            <IconX className="h-4 w-4" />
          </button>
        </div>

        <p className="text-sm leading-relaxed text-[color:var(--ink-2)]">
          Add {displaySpaName} to your home screen for faster booking, visit reminders and one-tap access to your
          wellness profile.
        </p>

        {ios || manual ? (
          <div className="spa-surface-soft space-y-3 p-4 text-xs text-[color:var(--ink-2)]">
            <div className="font-bold text-[color:var(--ink)]">
              {ios ? "Add to your iPhone home screen" : "Install from your browser menu"}
            </div>
            {!ios && (
              <ol className="space-y-2">
                <li className="flex gap-2">
                  <span className="font-bold text-[color:var(--brand-text)]">1.</span>
                  <span>
                    Tap the <strong>browser menu</strong> (the three dots at the top corner).
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="font-bold text-[color:var(--brand-text)]">2.</span>
                  <span>
                    Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="font-bold text-[color:var(--brand-text)]">3.</span>
                  <span>
                    Confirm <strong>Install</strong>. The app icon appears on your home screen.
                  </span>
                </li>
              </ol>
            )}
            {ios && (
            <ol className="space-y-2">
              <li className="flex gap-2">
                <span className="font-bold text-[color:var(--brand-text)]">1.</span>
                <span>
                  Tap the <strong>Share</strong> button in your browser toolbar.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="font-bold text-[color:var(--brand-text)]">2.</span>
                <span>
                  Scroll down and choose <strong>Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="font-bold text-[color:var(--brand-text)]">3.</span>
                <span>
                  Tap <strong>Add</strong>. The app icon appears on your home screen.
                </span>
              </li>
            </ol>
            )}
          </div>
        ) : (
          <ul className="space-y-2 text-xs text-[color:var(--ink-2)]">
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--champagne)]" aria-hidden="true" />
              Instant access from your home screen.
            </li>
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--champagne)]" aria-hidden="true" />
              Reminders for upcoming visits and consultations.
            </li>
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--champagne)]" aria-hidden="true" />
              Full-screen view without the browser bar.
            </li>
          </ul>
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button type="button" onClick={dismiss} className="spa-button spa-button-outline spa-button-sm">
            {ios || manual ? "Got it" : "Not now"}
          </button>
          {!ios && !manual && (
            <button
              type="button"
              onClick={() => void handleInstall()}
              disabled={busy}
              className="spa-button spa-button-ink spa-button-sm"
            >
              <IconDownload className="h-4 w-4" />
              {busy ? "Opening installer…" : "Install app"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
