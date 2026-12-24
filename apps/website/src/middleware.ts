import { NextResponse } from "next/server";
import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

const { auth } = NextAuth(authConfig);

const PLATFORM_HOSTS = new Set([
  "lodgecore.zubplug.com.ng",
  "lodgecore.zubplug.com.ng",
  "localhost",
  "127.0.0.1",
]);

function hostname(request: Request) {
  return new URL(request.url).hostname.toLowerCase();
}

function isAssetOrSpecialPath(pathname: string) {
  return (
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/book/") ||
    pathname.startsWith("/spa-book/") ||
    pathname === "/favicon.ico" ||
    pathname.includes(".")
  );
}

async function rewriteVerifiedCustomDomain(request: Request) {
  const url = new URL(request.url);
  const host = hostname(request);
  if (PLATFORM_HOSTS.has(host) || isAssetOrSpecialPath(url.pathname)) return null;

  // A custom domain enters at / and is rewritten internally to the existing
  // property booking route (or /spa-book/[slug] for Standalone Spas / /spa subpath).
  const lookupOrigin = new URL(request.url).origin || process.env.NEXT_PUBLIC_BOOKING_URL || "https://lodgecore.zubplug.com.ng";
  try {
    const lookup = await fetch(
      `${lookupOrigin}/api/internal/booking-domain/resolve?domain=${encodeURIComponent(host)}`,
      { cache: "no-store", headers: { "x-booking-domain-host": host } }
    );
    if (!lookup.ok) return null;
    const result = await lookup.json() as {
      found?: boolean;
      slug?: string;
      projectId?: string;
      propertyType?: string;
    };
    if (!result.found) return null;

    const target = new URL(request.url);
    if (result.projectId) {
      target.pathname = `/cms/${result.projectId}${url.pathname === "/" ? "" : url.pathname}`;
    } else if (result.slug) {
      if (result.propertyType === "STANDALONE_SPA") {
        const cleanSubpath =
          url.pathname === "/" || url.pathname === "/spa"
            ? ""
            : url.pathname.startsWith("/spa/")
              ? url.pathname.slice(4)
              : url.pathname;
        target.pathname = `/spa-book/${result.slug}${cleanSubpath}`;
      } else if (url.pathname === "/spa" || url.pathname.startsWith("/spa/")) {
        const spaSubpath = url.pathname === "/spa" ? "" : url.pathname.slice(4);
        target.pathname = `/spa-book/${result.slug}${spaSubpath}`;
      } else {
        target.pathname = `/book/${result.slug}${url.pathname === "/" ? "" : url.pathname}`;
      }
    } else {
      return null;
    }

    return target;
  } catch {
    // Unknown/unavailable domain lookup must not break the main website.
    return null;
  }
}

export default auth(async (request) => {
  const customDomainTarget = await rewriteVerifiedCustomDomain(request);
  if (customDomainTarget) {
    const response = NextResponse.rewrite(customDomainTarget);
    response.headers.set("x-booking-domain-routed", "true");
    return response;
  }

  const publicPortalPath = request.nextUrl.pathname === "/portal/login"
    || request.nextUrl.pathname === "/portal/register"
    || request.nextUrl.pathname.startsWith("/portal/verify-email/")
    || request.nextUrl.pathname.startsWith("/portal/invite/");
  if (!request.nextUrl.pathname.startsWith("/portal/") || publicPortalPath) return NextResponse.next();
  if (request.auth?.user) return NextResponse.next();
  const login = new URL("/portal/login", request.nextUrl);
  login.searchParams.set("callbackUrl", request.nextUrl.pathname);
  return NextResponse.redirect(login);
});

export const config = { matcher: ["/:path*"] };
