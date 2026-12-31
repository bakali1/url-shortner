import type { Metadata } from "next";
import Navbar from "@/components/Navbar";
import Hero from "@/components/Hero";
import RecentLinks from "@/components/RecentLinks";
import Features from "@/components/Features";
import Footer from "@/components/Footer";
import { LinkStoreProvider } from "@/components/LinkStore";
import { BASE_OPEN_GRAPH } from "@/lib/metadata";

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
  // Next.js shallow-replaces openGraph on child pages, so spread the base
  // OpenGraph fields to keep og:image, og:type, og:site_name, and og:locale.
  openGraph: {
    ...BASE_OPEN_GRAPH,
    url: "/",
  },
};

export default function Home() {
  return (
    /* MotionConfig and AuthProvider live in the root layout, so both routes
       share one session and one reduced-motion setting. Auth sits outside the
       link store: the store re-reads the backend whenever the session changes. */
    <LinkStoreProvider>
      <Navbar />

      <main>
        <Hero />
        <RecentLinks />
        <Features />
      </main>

      <Footer />
    </LinkStoreProvider>
  );
}
