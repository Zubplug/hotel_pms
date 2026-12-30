import { resolveCountryIso2 } from "@hotel-pms/types";

type HeaderReader = { get(name: string): string | null };

/**
 * Extracts the visitor's ISO-2 country code from AWS CloudFront/WAF, Cloudflare,
 * Vercel, or generic reverse-proxy geo headers.
 */
export function detectVisitorCountryFromHeaders(h: HeaderReader): string | null {
  const candidates = [
    h.get("cloudfront-viewer-country"),
    h.get("x-amzn-waf-country"),
    h.get("cf-ipcountry"),
    h.get("x-vercel-ip-country"),
    h.get("x-country-code"),
    h.get("x-geo-country"),
  ];
  for (const raw of candidates) {
    const code = resolveCountryIso2(raw);
    if (code && code !== "XX" && code !== "T1") return code;
  }
  return null;
}
