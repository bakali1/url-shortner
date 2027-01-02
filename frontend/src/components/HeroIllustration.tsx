"use client";

import * as React from "react";
import Image from "next/image";
import { useReducedMotion } from "framer-motion";

const artworkMask =
  "radial-gradient(ellipse 82% 84% at 50% 48%, #000 62%, rgb(0 0 0 / 94%) 70%, rgb(0 0 0 / 72%) 78%, rgb(0 0 0 / 36%) 86%, rgb(0 0 0 / 9%) 94%, transparent 100%)";

/**
 * Floating 3D illustration.
 *
 * The artwork is a transparent WebP, so it composites straight onto the hero
 * background — no cut-out rectangle, no drop shadow box. A pair of soft radial
 * glows sit behind it to seat it in the scene, and a radial mask dissolves the
 * outer edges into the page.
 */
export default function HeroIllustration() {
  const reduceMotion = useReducedMotion();
  const [failed, setFailed] = React.useState(false);

  return (
    <div
      className="relative isolate mx-auto aspect-[6/5] w-full max-w-[620px]"
      aria-hidden="false"
    >
      {/* Ambient purple glow behind the artwork */}
      <div
        aria-hidden="true"
        className="animate-pulse-glow pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[118%] w-[112%] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(closest-side, rgba(145,71,255,0.55), rgba(217,70,239,0.22) 55%, transparent 78%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-6 top-4 -z-10 size-56 rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(closest-side, rgba(192,132,252,0.35), transparent 72%)",
        }}
      />

      {failed ? (
        /* Graceful fallback: the composition survives a missing asset. */
        <div className="absolute inset-0 grid place-items-center rounded-[28px] border border-hairline bg-surface/60 p-8 text-center">
          <p className="max-w-xs text-sm text-muted">
            Your workspace, visualised — manage, track and optimise every link
            from one place.
          </p>
        </div>
      ) : (
        <div
          className={`relative h-full w-full${reduceMotion ? "" : " animate-float-soft"}`}
          style={{ WebkitMaskImage: artworkMask, maskImage: artworkMask }}
        >
          <Image
            src="/images/hero-illustration.webp"
            alt="Isometric 3D illustration of a glossy purple dashboard showing link management, total counts and a click analytics chart"
            fill
            sizes="(max-width: 1024px) 92vw, 46vw"
            priority
            quality={92}
            className="object-contain"
            onError={() => setFailed(true)}
          />
        </div>
      )}
    </div>
  );
}
