export interface QuotaState {
  used: number;
  limit: number;
  unlimited: boolean;
  remaining: number;
  /** 0..1 ratio for scaleX progress bars (0 when unlimited). */
  ratio: number;
  /** Explicit urgency state for textual messaging. */
  status: "unlimited" | "exhausted" | "last" | "normal";
  /** Human-readable status copy. */
  message: string;
}

export interface UsageLike {
  used: number;
  limit: number;
  unlimited: boolean;
  remaining: number;
}

/**
 * Derive plan quota wording and progress bar ratio from `/account/usage`,
 * falling back cleanly when a summary/entitlement pair is provided.
 */
export function resolveQuotaState(usage: UsageLike): QuotaState {
  const used = Math.max(0, usage.used);
  if (usage.unlimited || usage.limit < 0) {
    return {
      used,
      limit: -1,
      unlimited: true,
      remaining: Infinity,
      ratio: 0,
      status: "unlimited",
      message: "Unlimited links",
    };
  }
  const limit = Math.max(1, usage.limit);
  const remaining = Math.max(0, usage.remaining);
  const ratio = Math.min(1, used / limit);

  if (remaining === 0) {
    return {
      used,
      limit,
      unlimited: false,
      remaining,
      ratio,
      status: "exhausted",
      message: "Link limit reached. Upgrade to create more links.",
    };
  }
  if (remaining === 1) {
    return {
      used,
      limit,
      unlimited: false,
      remaining,
      ratio,
      status: "last",
      message: "1 link remaining.",
    };
  }
  return {
    used,
    limit,
    unlimited: false,
    remaining,
    ratio,
    status: "normal",
    message: `${remaining} links remaining.`,
  };
}

export interface TimeLeftInfo {
  label: string;
  /** Under 48h — worth shouting about. */
  urgent: boolean;
  /** Within 7 days. */
  soon: boolean;
  expiresAt: string | null;
}

/** Human "time left" copy for a link's expiry, using explicit urgency phrasing. */
export function formatTimeLeft(expiresAt: string | null | undefined, now: number): TimeLeftInfo {
  const value = expiresAt ?? null;
  if (!value) return { label: "Never expires", urgent: false, soon: false, expiresAt: value };
  const at = new Date(value).getTime();
  if (Number.isNaN(at)) {
    return { label: "Never expires", urgent: false, soon: false, expiresAt: value };
  }
  const diff = at - now;
  if (diff <= 0) return { label: "Expired", urgent: true, soon: false, expiresAt: value };
  const minutes = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  const label =
    days >= 2
      ? `${days}d left`
      : hours >= 1
        ? `Expires in ${hours}h`
        : `Expires in ${Math.max(1, minutes)}m`;
  return {
    label,
    urgent: diff < 48 * 3_600_000,
    soon: diff < 7 * 86_400_000,
    expiresAt: value,
  };
}
