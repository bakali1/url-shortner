import type { Metadata } from "next";

const DEFAULT_METADATA_ORIGIN = "https://shortly.app";

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]" ||
    normalized === "0.0.0.0" ||
    normalized.endsWith(".localhost")
  );
}

/**
 * Normalize `NEXT_PUBLIC_SHORT_DOMAIN` into an http(s) origin URL for Next.js
 * `metadataBase`. Handles scheme-less hosts (including `localhost:3000` and
 * `short.ly:8443`), rejects non-http(s) and opaque schemes, and falls back
 * safely to the production origin.
 */
export function resolveMetadataBase(
  raw: string | undefined = process.env.NEXT_PUBLIC_SHORT_DOMAIN,
): URL {
  const configured = raw?.trim();
  if (!configured) {
    return new URL(DEFAULT_METADATA_ORIGIN);
  }

  let candidate: string;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(configured)) {
    candidate = configured;
  } else if (/^(?:javascript|data|vbscript|mailto|file|blob|ftp):/i.test(configured)) {
    return new URL(DEFAULT_METADATA_ORIGIN);
  } else {
    const authority = configured.split(/[/?#]/, 1)[0] ?? "";
    // Reject opaque URI schemes (e.g. `foo:bar`) while still accepting
    // scheme-less host:port values like `localhost:3000` or `[::1]:3000`.
    if (authority.includes(":") && !authority.startsWith("[")) {
      const parts = authority.split(":");
      if (parts.length !== 2 || !/^\d+$/.test(parts[1])) {
        return new URL(DEFAULT_METADATA_ORIGIN);
      }
    }
    const host = authority.startsWith("[")
      ? authority.slice(0, authority.indexOf("]") + 1)
      : (authority.split(":", 1)[0] ?? "");
    if (!host) {
      return new URL(DEFAULT_METADATA_ORIGIN);
    }
    const protocol = isLocalHostname(host) ? "http" : "https";
    candidate = `${protocol}://${configured}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return new URL(DEFAULT_METADATA_ORIGIN);
    }
    if (!parsed.hostname) {
      return new URL(DEFAULT_METADATA_ORIGIN);
    }
    return new URL(parsed.origin);
  } catch {
    return new URL(DEFAULT_METADATA_ORIGIN);
  }
}

export const SITE_TITLE = "Shortly — Long URLs. Short links. Big impact.";
export const SITE_DESCRIPTION =
  "Turn long, unwieldy URLs into short, memorable links. Custom aliases, click analytics, QR codes and secure redirects in one elegant workspace.";
export const SHARE_DESCRIPTION =
  "Turn long, unwieldy URLs into short, memorable links with analytics, QR codes and custom aliases.";

export const OG_IMAGE = {
  url: "/images/shortly-og.png",
  width: 1200,
  height: 630,
  alt: "Shortly — Long URLs. Short links. Big impact. Custom aliases, click analytics, and QR codes.",
};

export const BASE_OPEN_GRAPH: NonNullable<Metadata["openGraph"]> = {
  title: SITE_TITLE,
  description: SHARE_DESCRIPTION,
  type: "website",
  locale: "en_US",
  siteName: "Shortly",
  images: [OG_IMAGE],
};

export const BASE_TWITTER: NonNullable<Metadata["twitter"]> = {
  card: "summary_large_image",
  title: SITE_TITLE,
  description: SHARE_DESCRIPTION,
  images: [OG_IMAGE],
};
