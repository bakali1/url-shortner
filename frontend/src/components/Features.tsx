"use client";

import * as React from "react";
import { motion } from "framer-motion";
import {
  BarChart3,
  Layers,
  QrCode,
  ShieldCheck,
  Tag,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useHydratedReducedMotion } from "@/lib/useHydratedReducedMotion";
import { cn } from "@/lib/utils";

interface Feature {
  title: string;
  description: string;
  icon: LucideIcon;
  /** Tailwind span classes that create the bento rhythm. */
  span: string;
  accent: string;
  /** Optional bespoke visual for the card. */
  visual?: "bars" | "qr";
}

const FEATURES: Feature[] = [
  {
    title: "Instant URL shortening",
    description:
      "Paste a link and get a clean, shareable URL in milliseconds — no queue, no reload, no friction.",
    icon: Zap,
    span: "md:col-span-2",
    accent: "from-[#9147FF] to-[#C084FC]",
  },
  {
    title: "Custom aliases",
    description:
      "Claim a readable slug like /launch so your links stay on-brand everywhere they appear.",
    icon: Tag,
    span: "md:col-span-1",
    accent: "from-[#C084FC] to-[#F0ABFC]",
  },
  {
    title: "Click analytics",
    description:
      "Track daily clicks and explore referrers, countries, devices and browsers with advanced analytics.",
    icon: BarChart3,
    span: "md:col-span-1 md:row-span-2",
    accent: "from-[#D946EF] to-[#9147FF]",
    visual: "bars",
  },
  {
    title: "QR code generation",
    description:
      "Every short link ships with a scannable QR code, ready for print, packaging or slides.",
    icon: QrCode,
    span: "md:col-span-1",
    accent: "from-[#A855F7] to-[#6D28D9]",
    visual: "qr",
  },
  {
    title: "Link management",
    description:
      "Edit destinations, set expiry dates, pause or delete links from a single dashboard.",
    icon: Layers,
    span: "md:col-span-1",
    accent: "from-[#8B5CF6] to-[#C084FC]",
  },
  {
    title: "Secure redirects",
    description:
      "Rate limiting, password-protected links and abuse monitoring keep every hop trustworthy.",
    icon: ShieldCheck,
    span: "md:col-span-2",
    accent: "from-[#7C3AED] to-[#D946EF]",
  },
];

/** Bento grid of platform capabilities. */
export default function Features() {
  const reduceMotion = useHydratedReducedMotion();

  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="relative mx-auto w-full max-w-7xl scroll-mt-24 px-5 pb-24 sm:px-8"
    >
      <div className="max-w-2xl">
        <Badge>Built for performance</Badge>
        <h2
          id="features-heading"
          className="mt-3 text-[28px] font-semibold tracking-[-0.025em] text-paper sm:text-[34px]"
        >
          Everything a serious link needs
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">
          A focused toolset — no bloated dashboards, no features you will never
          open. Just the parts that make a short link work harder.
        </p>
      </div>

      <motion.div
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.15 }}
        variants={{
          hidden: {},
          show: {
            transition: { staggerChildren: reduceMotion ? 0 : 0.08 },
          },
        }}
        className="mt-9 grid grid-cols-1 gap-4 md:grid-cols-3 md:auto-rows-[minmax(196px,auto)]"
      >
        {FEATURES.map((feature) => (
          <motion.article
            key={feature.title}
            variants={{
              hidden: reduceMotion ? { opacity: 1 } : { opacity: 0, y: 24 },
              show: {
                opacity: 1,
                y: 0,
                transition: {
                  duration: reduceMotion ? 0 : 0.6,
                  ease: [0.22, 1, 0.36, 1],
                },
              },
            }}
            className={cn(
              "motion-reveal-safe group relative flex flex-col overflow-clip rounded-3xl border border-hairline",
              "bg-gradient-to-br from-white/[0.055] via-white/[0.02] to-white/[0.01]",
              "p-6 backdrop-blur-xl transition-[translate,border-color] duration-200",
              "hover:-translate-y-0.5 hover:border-brand/40",
              "hover:shadow-[0_28px_60px_-30px_rgba(145,71,255,0.75)]",
              feature.span,
            )}
          >
            {/* Corner bloom on hover */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl"
            >
              <div
                className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full opacity-0 blur-3xl transition-opacity duration-700 group-hover:opacity-100"
                style={{
                  background:
                    "radial-gradient(closest-side, rgba(145,71,255,0.45), transparent 75%)",
                }}
              />
            </div>

            <span
              className={cn(
                "relative grid size-11 place-items-center rounded-xl bg-gradient-to-br text-white shadow-[0_12px_28px_-14px_rgba(145,71,255,1)]",
                feature.accent,
              )}
            >
              <feature.icon className="size-[19px]" strokeWidth={2} />
            </span>

            <h3 className="relative mt-4 text-[17px] font-semibold tracking-tight text-paper">
              {feature.title}
            </h3>
            <p className="relative mt-2 max-w-md text-[13.5px] leading-relaxed text-muted">
              {feature.description}
            </p>

            {feature.visual === "bars" && <MiniBars />}
            {feature.visual === "qr" && <MiniQr />}
          </motion.article>
        ))}
      </motion.div>
    </section>
  );
}

/** Decorative trend bars for the analytics card. */
function MiniBars() {
  const reduceMotion = useHydratedReducedMotion();
  const heights = [34, 52, 41, 68, 57, 86, 74];
  return (
    <div
      aria-hidden="true"
      className="relative mt-auto flex h-32 items-end gap-2 pt-7"
    >
      {heights.map((height, index) => (
        <motion.span
          key={index}
          initial={reduceMotion ? false : { scaleY: 0 }}
          whileInView={{ scaleY: 1 }}
          viewport={{ once: true }}
          transition={{
            duration: reduceMotion ? 0 : 0.48,
            delay: reduceMotion ? 0 : 0.05 * index,
            ease: [0.22, 1, 0.36, 1],
          }}
          className={cn(
            "motion-reveal-safe origin-bottom flex-1 rounded-t-md bg-gradient-to-t",
            index === heights.length - 1
              ? "from-[#D946EF] to-[#C084FC]"
              : "from-[#9147FF]/45 to-[#C084FC]/70",
          )}
          style={{ height: `${height}%`, minHeight: 6 }}
        />
      ))}
      <span className="code-numeric absolute -top-1 right-0 text-[11px] font-semibold text-brand-soft">
        +12.5%
      </span>
    </div>
  );
}

/** Decorative QR glyph for the QR card. */
function MiniQr() {
  const cells = [
    1, 1, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 0, 1, 0,
    1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 0,
  ];
  return (
    <div
      aria-hidden="true"
      className="absolute right-5 top-5 grid size-[74px] grid-cols-6 gap-[3px] rounded-lg border border-hairline bg-white/[0.06] p-2 opacity-60 transition-opacity duration-500 group-hover:opacity-100"
    >
      {cells.map((cell, index) => (
        <span
          key={index}
          className={cn(
            "rounded-[2px]",
            cell ? "bg-brand-soft/85" : "bg-transparent",
          )}
        />
      ))}
    </div>
  );
}
