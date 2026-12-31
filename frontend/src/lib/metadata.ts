import type { Metadata } from "next";

export function resolveMetadataBase(): URL {
  const configured = process.env.NEXT_PUBLIC_SHORT_DOMAIN?.trim();
  if (configured) {
    try {
      return new URL(configured);
    } catch {
      try {
        return new URL(`https://${configured}`);
      } catch {
        // Fall through to production domain fallback below.
      }
    }
  }
  return new URL("https://shortly.app");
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
