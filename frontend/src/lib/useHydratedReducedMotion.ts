"use client";

import * as React from "react";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(callback: () => void): () => void {
  const media = window.matchMedia(REDUCED_MOTION_QUERY);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function getSnapshot(): boolean {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getServerSnapshot(): boolean {
  return false;
}

/**
 * Hydration-safe `prefers-reduced-motion: reduce` hook.
 * Always returns `false` on the server and during the initial client hydration
 * render so SSR HTML and first client markup match deterministically, then
 * switches to the live media-query value immediately after hydration.
 *
 * Pair SSR-animated elements with `.motion-reveal-safe` in `accessibility.css`
 * so reduced-motion users see immediate visible content on first paint.
 */
export function useHydratedReducedMotion(): boolean {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
