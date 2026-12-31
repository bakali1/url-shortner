import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { MotionConfig } from "framer-motion";

import { AuthProvider } from "@/components/AuthProvider";
import {
  BASE_OPEN_GRAPH,
  BASE_TWITTER,
  resolveMetadataBase,
  SITE_DESCRIPTION,
  SITE_TITLE,
} from "@/lib/metadata";

import "./globals.css";
import "./accessibility.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  keywords: [
    "url shortener",
    "short links",
    "link analytics",
    "qr code",
    "custom alias",
  ],
  openGraph: BASE_OPEN_GRAPH,
  twitter: BASE_TWITTER,
};

export const viewport: Viewport = {
  themeColor: "#0C0B1E",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="antialiased">
        {/* `reducedMotion="user"` makes every Framer Motion animation honour
            the OS-level "reduce motion" setting; CSS animations are handled
            in globals.css by the same media query.

            Auth is mounted here rather than per page so the home and
            dashboard routes share one recovered session instead of each
            calling `/auth/refresh` on mount. */}
        <MotionConfig reducedMotion="user">
          <AuthProvider>{children}</AuthProvider>
        </MotionConfig>
      </body>
    </html>
  );
}
