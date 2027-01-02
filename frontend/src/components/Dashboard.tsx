"use client";

import MyLinks, { LinkActions } from "./MyLinks";
import { Failure } from "./Workspace";
import { useResource } from "@/lib/useResource";
import LinkOptions, { readOptions } from "./LinkOptions";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  CalendarCheck,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  Copy,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MousePointerClick,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserRound,
  Users,
} from "lucide-react";

import {
  ANALYTICS_RANGES,
  ApiError,
  copyToClipboard,
  fetchAdvancedAnalytics,
  getUsage,
  loadOwnedLinks,
  loadAnalytics,
  formatDate,
  normalizeUrl,
  prettyShortUrl,
  relativeTime,
  shortenUrl,
  stripProtocol,
  type AdvancedAnalytics,
  type BreakdownEntry,
  type DailyClicks,
  type LinkAnalytics,
  type ShortenedLink,
  type UsageSummary,
  type UserProfile,
} from "@/services/api";
import { useAuth } from "@/components/AuthProvider";
import AccountPanel from "@/components/AccountPanel";
import ClickChart from "@/components/ClickChart";
import QrCodeDialog from "@/components/QrCodeDialog";
import { formatTimeLeft, resolveQuotaState, type QuotaState } from "@/lib/quota";
import { useHydratedReducedMotion } from "@/lib/useHydratedReducedMotion";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const LIGHT_CARD = "workspace-card p-4 sm:p-5";
const SOFT_TEXT = "text-workspace-muted";

type View = "links" | "overview" | "analytics" | "account";

/**
 * The dashboard: a sidebar workspace over the waves artwork — overview with
 * counts, a per-link click chart, top links, quick create, expiring links
 * and plan usage; plus analytics breakdowns and the account panel.
 *
 * Everything is read from the backend on mount — there is no local copy of
 * any row. The sign-in wall mirrors the "Track & Manage" gate: signed-out
 * visitors are asked to sign in instead of being shown an empty workspace.
 */
export default function Dashboard() {
  const { status, user, openAuth } = useAuth();

  return (
    <section id="dashboard" aria-labelledby="dashboard-heading" className="relative">
      {/* Waves artwork, fixed behind the workspace (and footer). */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
        <Image
          src="/images/dashboard-bg.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-center"
        />
        <div className="dashboard-scrim absolute inset-0" />
      </div>

      <div className="page-shell relative z-10 scroll-mt-24 pb-12 pt-28">
        <h1 id="dashboard-heading" className="sr-only">
          Your dashboard
        </h1>

        {status === "loading" && <LoadingWall />}
        {status === "anonymous" && (
          <SignInWall onSignIn={() => openAuth("signin", "dashboard")} />
        )}
        {/* Keyed by account so switching users never flashes the previous
            account's rows while the new one loads. */}
        {status === "authenticated" && user && (
          <DashboardBody key={user.id} user={user} />
        )}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Gates                                                                       */
/* -------------------------------------------------------------------------- */

function LoadingWall() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading dashboard">
      <div className="h-20 animate-pulse rounded-workspace bg-workspace-end/35 backdrop-blur-xl" />
      <div className="grid gap-4 lg:grid-cols-[208px_minmax(0,1fr)]">
        <div className="hidden h-96 animate-pulse rounded-workspace bg-white/40 lg:block" />
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((card) => (
              <div
                key={card}
                className="h-24 animate-pulse rounded-workspace bg-workspace-end/35 backdrop-blur-xl"
              />
            ))}
          </div>
          <div className="h-80 animate-pulse rounded-workspace bg-workspace-end/35 backdrop-blur-xl" />
        </div>
      </div>
    </div>
  );
}

function SignInWall({ onSignIn }: { onSignIn: () => void }) {
  return (
    <div className={`${LIGHT_CARD} mx-auto mt-6 max-w-xl text-center`}>
      <span className="mx-auto grid size-11 place-items-center rounded-xl bg-brand/15 text-brand">
        <BarChart3 className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-4 text-sm font-medium">Your dashboard lives in your account</p>
      <p className={`mx-auto mt-1.5 max-w-md text-[13px] ${SOFT_TEXT}`}>
        Sign in to manage your links, view click activity and review your plan.
      </p>
      <Button variant="gradient" className="mt-5" onClick={onSignIn}>
        <LogIn className="size-4" aria-hidden="true" />
        Sign in to view your dashboard
      </Button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

function initialsOf(user: UserProfile): string {
  const source = user.displayName?.trim() || user.email;
  const parts = source.split(/[\s@]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

function firstNameOf(user: UserProfile): string {
  return user.displayName?.trim().split(/\s+/)[0] || "there";
}

function timeLeft(link: ShortenedLink, now: number) {
  return formatTimeLeft(link.expiresAt, now);
}

/* -------------------------------------------------------------------------- */
/* Body                                                                        */
/* -------------------------------------------------------------------------- */

function DashboardBody({ user }: { user: UserProfile }) {
  const { openUpgrade, signOut, plan, planError, reloadPlan } = useAuth();
  const reduceMotion = useHydratedReducedMotion();

  const [view, setView] = React.useState<View>("overview");
  // Analytics cards below stay hidden until the teaser card is clicked.
  const [showAnalytics, setShowAnalytics] = React.useState(false);
  const [days, setDays] = React.useState<number>(30);
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [notice, setNotice] = React.useState("");
  const [formVersion, setFormVersion] = React.useState(0);
  const account = useResource(view === "overview" || view === "analytics" ? loadOwnedLinks : null);
  const usageResource = useResource(getUsage);
  const links = React.useMemo(() => account.data?.items ?? [], [account.data]);
  // Prefer the authoritative `/account/usage` response for quota wording and
  // fall back gracefully to the list summary + plan entitlements if unavailable.
  const quota: QuotaState | null = React.useMemo(() => {
    if (usageResource.data) return resolveQuotaState(usageResource.data);
    if (account.data && plan) {
      const limit = plan.entitlements.maxLinks;
      const used = account.data.summary.totalLinks;
      return resolveQuotaState({
        used,
        limit,
        unlimited: limit < 0,
        remaining: limit < 0 ? Infinity : Math.max(0, limit - used),
      });
    }
    return null;
  }, [usageResource.data, account.data, plan]);
  const summary = account.data && plan ? { ...account.data.summary, maxLinks: plan.entitlements.maxLinks } : null;
  const selected = links.find((link) => link.id === selectedId) ?? links[0];
  const individual = view === "analytics" ? selected : undefined;
  const readRows = React.useCallback((signal: AbortSignal) =>
    loadAnalytics(individual ? [individual] : links, days, signal),
    [individual, links, days]);
  const analytics = useResource(links.length ? readRows : null);
  const rows = React.useMemo(() => analytics.data?.rows ?? {}, [analytics.data]);
  const analyticsLoading = analytics.loading;
  const rowsError = analytics.error || analytics.data?.failure || null;
  const readAdvanced = React.useCallback(() => fetchAdvancedAnalytics(selected.id, days), [selected, days]);
  const advanced = useResource(view === "analytics" && selected && plan?.entitlements.advancedAnalytics ? readAdvanced : null);

  // Tick so "time left" labels stay honest while the page sits open.
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const totals = React.useMemo(() => ({
    clicks: Object.values(rows).reduce((sum, row) => sum + row.totalClicks, 0),
    covered: Object.keys(rows).length,
  }), [rows]);

  const topLinks = React.useMemo(
    () =>
      [...links]
        .filter((link) => rows[link.id])
        .map((link) => ({ link, clicks: rows[link.id].totalClicks }))
        .sort((a, b) => b.clicks - a.clicks)
        .slice(0, 5),
    [links, rows],
  );

  const expiringSoon = React.useMemo(
    () =>
      links
        .filter((link) => {
          const at = link.expiresAt ? new Date(link.expiresAt).getTime() : NaN;
          return link.status === "ACTIVE" && at > now;
        })
        .sort(
          (a, b) =>
            new Date(a.expiresAt as string).getTime() -
            new Date(b.expiresAt as string).getTime(),
        ),
    [links, now],
  );

  const expiringThisWeek = expiringSoon.filter(
    (link) => timeLeft(link, now).soon,
  ).length;

  // All links' daily clicks summed per day — the trend chart's series.
  const trendSeries = React.useMemo<Pick<DailyClicks, 'clicks' | 'day'>[]>(() => {
    const byDay = new Map<string, Pick<DailyClicks, "day" | "clicks">>();
    for (const analytics of Object.values(rows)) {
      for (const point of analytics.series) {
        const current = byDay.get(point.day);
        if (current) {
          current.clicks += point.clicks;
        } else {
          byDay.set(point.day, { day: point.day, clicks: point.clicks });
        }
      }
    }
    return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  }, [rows]);

  const scrollToId = (id: string) =>
    window.setTimeout(() => {
      const prefersReduced =
        reduceMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document
        .getElementById(id)
        ?.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "start" });
    }, 60);

  const handleCreated = (link: ShortenedLink) => {
    setNotice("");
    setView("overview");
    setSelectedId(link.id);
    account.reload();
    usageResource.reload();
  };

  const viewAnalytics = (id: number) => {
    setSelectedId(id);
    setView("analytics");
    scrollToId("link-analytics");
  };
  const changed = (message: string) => {
    setFormVersion((n) => n + 1);
    setNotice(message);
    account.reload();
    usageResource.reload();
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[208px_minmax(0,1fr)]">
      <Sidebar
        user={user}
        view={view}
        onNavigate={setView}
        quota={quota}
        onUpgrade={() => openUpgrade("plan")}
        onSignOut={() => void signOut()}
      />

      <div className="min-w-0 space-y-4">
        <WelcomeBar
          user={user}
          onCreate={() => {
            setView("overview");
            scrollToId("create-link");
          }}
          onUpgrade={() => openUpgrade("plan")}
        />

        <MobileNav view={view} onNavigate={setView} />
        {user.role === "ADMIN" && <Link href="/admin" className="block rounded-xl bg-sidebar p-3 text-center text-sm text-white lg:hidden">Administration</Link>}
        {planError && <Failure error={planError} retry={reloadPlan} />}
        {account.error && <Failure error={account.error} retry={account.reload} />}
        {view === "links" && (
          <MyLinks
            onChange={() => {
              setNotice("");
              usageResource.reload();
            }}
            onAnalytics={viewAnalytics}
          />
        )}
        {view === "overview" && notice && <p role="status" className={cn(LIGHT_CARD, "text-sm")}>{notice}</p>}
        {view === "overview" && rowsError && (
          <Failure error={`Partial analytics: ${totals.covered} of ${links.length} links. Trends and ranking include available links only. ${rowsError}`} retry={analytics.reload} />
        )}

        {view === "overview" && (
          <>
            {/* Wide create panel right at the top of the workspace. */}
            <CreateLinkCard key={formVersion} onCreated={handleCreated} />

            {account.loading ? <LoadingWall /> : account.error ? null : links.length === 0 ? (
              <div className="mx-auto w-full max-w-3xl">
                <EmptyWorkspace />
              </div>
            ) : (
              <>
                {/* Links first, analytics below — your links are the product.
                    Split in half: list on the left, the 4 info cards on the right. */}
                <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-2">
                  <div className="relative min-w-0">
                    <LinkList
                      links={links}
                      rows={rows}
                      selectedId={selected?.id ?? null}
                      days={days}
                      loading={analyticsLoading}
                      onChange={changed}
                      onAnalytics={viewAnalytics}
                      onSelect={(id) => {
                        setSelectedId(id);
                        setShowAnalytics(true);
                        scrollToId("chart-card");
                      }}
                    />
                  </div>
                  {account.data && (
                    <StatCards
                      summary={account.data.summary}
                      days={days}
                      totals={totals}
                      series={trendSeries}
                      loading={analyticsLoading}
                      expiringThisWeek={expiringThisWeek}
                      analyticsOpen={showAnalytics}
                      onToggleAnalytics={() => {
                        const next = !showAnalytics;
                        setShowAnalytics(next);
                        if (next) scrollToId("analytics-section");
                      }}
                      selectedLabel={
                        selected ? prettyShortUrl(selected) : null
                      }
                    />
                  )}
                </div>

                <AnimatePresence initial={false}>
                  {showAnalytics && (
                    <motion.div
                      key="analytics"
                      id="analytics-section"
                      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
                      transition={{ duration: reduceMotion ? 0 : 0.26, ease: [0.22, 1, 0.36, 1] }}
                      className="scroll-mt-28 space-y-4"
                    >
                {selected && (
                  <SelectedLinkStrip
                    link={selected}
                    analytics={rows[selected.id]}
                    days={days}
                    loading={analyticsLoading}
                    now={now}
                  />
                )}

                <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
                  <ChartCard
                    link={selected}
                    analytics={selected ? rows[selected.id] : undefined}
                    days={days}
                    loading={analyticsLoading}
                    error={selected && rows[selected.id] ? null : rowsError}
                    now={now}
                    rangePicker={<RangePicker value={days} onChange={setDays} />}
                  />
                  <TopLinks
                    entries={topLinks}
                    totalClicks={totals.clicks}
                    loading={analyticsLoading}
                    selectedId={selected?.id ?? null}
                    onSelect={(id) => {
                      setSelectedId(id);
                      scrollToId("chart-card");
                    }}
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <ExpiringSoonCard links={expiringSoon} now={now} />
                  <PlanUsageCard
                    user={user}
                    summary={summary}
                    quota={quota}
                    onUpgrade={() => openUpgrade("plan")}
                  />
                </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}
          </>
        )}

        {view === "analytics" && !account.error && (
          account.loading ? <LoadingWall /> : !selected ? <EmptyWorkspace /> : (
            <section id="link-analytics" className="scroll-mt-28 space-y-4">
              <div className={cn(LIGHT_CARD, "flex flex-wrap items-center justify-between gap-3")}>
                <select aria-label="Link for analytics" className="workspace-field max-w-full flex-1 px-3 py-2" value={selected.id}
                  onChange={(event) => setSelectedId(Number(event.target.value))}>
                  {links.map((link) => <option key={link.id} value={link.id}>{prettyShortUrl(link)}</option>)}
                </select>
                <RangePicker value={days} onChange={setDays} />
              </div>
              <ChartCard link={selected} analytics={rows[selected.id]} days={days} loading={analyticsLoading}
                error={rowsError} now={now} rangePicker={null} />
              {rowsError && <Button onClick={analytics.reload}>Retry analytics</Button>}
              {plan && <AdvancedSection
                allowed={plan.entitlements.advancedAnalytics}
                days={days}
                advanced={advanced.data ?? null}
                error={advanced.error ?? null}
                linkLabel={prettyShortUrl(selected)}
                onUpgrade={() => openUpgrade("analytics")}
              />}
              {advanced.error && <Button onClick={advanced.reload}>Retry breakdowns</Button>}
            </section>
          )
        )}

        {view === "account" && <AccountPanel user={user} />}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Sidebar + welcome bar                                                       */
/* -------------------------------------------------------------------------- */

const NAV_ITEMS: { key: View; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "overview", label: "Dashboard", icon: LayoutGrid },
  { key: "links", label: "My Links", icon: Link2 },
  { key: "analytics", label: "Analytics", icon: BarChart3 },
  { key: "account", label: "Account", icon: UserRound },
];

function Sidebar({
  user,
  view,
  onNavigate,
  quota,
  onUpgrade,
  onSignOut,
}: {
  user: UserProfile;
  view: View;
  onNavigate: (view: View) => void;
  quota: QuotaState | null;
  onUpgrade: () => void;
  onSignOut: () => void;
}) {
  return (
    <aside className="hidden h-full rounded-workspace bg-gradient-to-b from-sidebar via-sidebar-mid to-sidebar-end p-5 text-white shadow-[0_24px_55px_-20px_rgba(10,6,35,0.65)] lg:flex lg:flex-col">
      <div className="flex items-center gap-2.5 pb-4">
        <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand to-glow text-white shadow-[0_10px_24px_-8px_rgba(145,71,255,0.9)]">
          <Link2 className="size-4" aria-hidden="true" />
        </span>
        <span className="text-[15px] font-semibold tracking-tight">Shortly</span>
        <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/70">
          {user.planTier}
        </span>
      </div>

      <nav aria-label="Dashboard" className="-mx-2 space-y-1">
        {NAV_ITEMS.map((item) => {
          const active = view === item.key;
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.key)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl border border-transparent px-2 py-2 text-left text-[13px] font-medium transition-colors",
                active
                  ? "bg-gradient-to-r from-brand to-brand-mid text-white inset-ring inset-ring-white/20 shadow-brand"
                  : "text-white/65 hover:bg-white/[0.06] hover:text-white focus-visible:bg-white/[0.06] focus-visible:text-white",
              )}
            >
              <Icon className="size-4 shrink-0" />
              {item.label}
            </button>
          );
        })}
        {user.role === "ADMIN" && (
          <Link
            href="/admin"
            className="flex items-center gap-3 rounded-xl border border-transparent px-2 py-2 text-[13px] font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:text-white"
          >
            <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
            Administration ↗
          </Link>
        )}
      </nav>

      {quota && (
        <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-white/50">
            Links used
          </p>
          <p className={cn("mt-1 text-sm font-semibold", !quota.unlimited && "code-numeric")}>
            {quota.unlimited ? (
              "Unlimited links"
            ) : (
              <>
                {quota.used}
                <span className="text-white/50"> / {quota.limit}</span>
              </>
            )}
          </p>
          {!quota.unlimited && (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={quota.limit}
              aria-valuenow={quota.used}
              aria-label={`${quota.used} of ${quota.limit} links used`}
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"
            >
              <div
                className="h-full w-full origin-left rounded-full bg-gradient-to-r from-brand to-glow transition-transform duration-300"
                style={{ transform: `scaleX(${quota.ratio})` }}
              />
            </div>
          )}
          {quota.status === "exhausted" && (
            <p className="mt-2 flex items-start gap-1.5 text-[11px] font-medium leading-snug text-rose-200">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{quota.message}</span>
            </p>
          )}
          {quota.status === "last" && (
            <p className="mt-2 text-[11px] font-medium text-amber-200">{quota.message}</p>
          )}
          {user.planTier !== "PAID" && (
            <button
              type="button"
              onClick={onUpgrade}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-gradient-to-r from-brand to-glow px-3 py-2 text-[12px] font-medium text-white shadow-[0_10px_22px_-8px_rgba(217,70,239,0.7)] transition-opacity hover:opacity-90"
            >
              <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
              Upgrade plan
            </button>
          )}
        </div>
      )}

      <div className="mt-auto flex items-center gap-2.5 border-t border-hairline pt-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-soft to-glow text-[12px] font-bold text-white">
          {initialsOf(user)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">
            {user.displayName?.trim() || "Your account"}
          </span>
          <span className="block truncate text-[11px] text-white/50">{user.email}</span>
        </span>
        <button
          type="button"
          onClick={onSignOut}
          aria-label="Sign out"
          title="Sign out"
          className="grid size-8 shrink-0 place-items-center rounded-lg text-white/60 transition-colors hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:text-white"
        >
          <LogOut className="size-4" aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}

function MobileNav({
  view,
  onNavigate,
}: {
  view: View;
  onNavigate: (view: View) => void;
}) {
  return (
    <nav aria-label="Dashboard" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:hidden">
      {NAV_ITEMS.map((item) => {
        const active = view === item.key;
        const Icon = item.icon;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onNavigate(item.key)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-[13px] font-medium backdrop-blur-xl transition-all",
              active
                ? "border-brand/60 bg-brand text-white shadow-[0_12px_28px_-10px_rgba(145,71,255,0.9)]"
                : "border-white/15 bg-sidebar-mid text-white/70 hover:text-white focus-visible:text-white",
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}

function WelcomeBar({
  user,
  onCreate,
  onUpgrade,
}: {
  user: UserProfile;
  onCreate: () => void;
  onUpgrade: () => void;
}) {
  return (
    <header className={`${LIGHT_CARD} flex flex-wrap items-center gap-3`}>
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-soft to-glow text-[13px] font-bold text-white shadow-[0_12px_26px_-10px_rgba(145,71,255,0.8)]">
        {initialsOf(user)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[16px] font-semibold tracking-tight">
          Welcome back, <span className="text-brand">{firstNameOf(user)}</span>!
        </p>
        <p className={`truncate text-[13px] ${SOFT_TEXT}`}>{user.email}</p>
      </div>

      <span
        className={cn(
          "hidden rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide sm:inline-block",
          user.planTier === "PAID"
            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
            : "border-workspace-line bg-workspace-soft/70 text-workspace-muted",
        )}
      >
        {user.planTier} plan
      </span>

      {user.planTier !== "PAID" && (
        <Button
          variant="outline"
          onClick={onUpgrade}
          className="hidden border-workspace-line bg-gradient-to-r from-brand/20 to-glow/20 text-brand-deep shadow-[0_8px_20px_-10px_rgba(168,85,247,0.55)] backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:bg-workspace-soft/40 hover:from-brand/30 hover:to-glow/30 hover:text-workspace-ink focus-visible:from-brand/30 focus-visible:to-glow/30 focus-visible:text-workspace-ink sm:inline-flex"
        >
          <Sparkles className="size-4 text-brand" aria-hidden="true" />
          Upgrade
        </Button>
      )}
      <Button variant="gradient" onClick={onCreate}>
        <Plus className="size-4" aria-hidden="true" />
        <span className="hidden sm:inline">New link</span>
        <span className="sm:hidden">New</span>
      </Button>
    </header>
  );
}

/* -------------------------------------------------------------------------- */
/* Stat cards                                                                  */
/* -------------------------------------------------------------------------- */

function StatCards({
  summary,
  days,
  totals,
  series,
  loading,
  expiringThisWeek,
  analyticsOpen,
  onToggleAnalytics,
  selectedLabel,
}: {
  summary: UsageSummary;
  days: number;
  totals: { clicks: number; covered: number };
  series: Pick<DailyClicks, 'day' | 'clicks'>[];
  loading: boolean;
  expiringThisWeek: number;
  analyticsOpen: boolean;
  onToggleAnalytics: () => void;
  selectedLabel: string | null;
}) {
  const stats: {
    label: string;
    value: string;
    icon: React.ComponentType<{ className?: string }>;
    tile: string;
    trend?: boolean;
  }[] = [
    {
      label: "Active links",
      value: summary.activeLinks.toLocaleString(),
      icon: Link2,
      tile: "bg-gradient-to-br from-brand to-glow text-white shadow-[0_10px_22px_-8px_rgba(217,70,239,0.7)]",
      trend: true,
    },
    {
      label: "Expiring in 7 days",
      value: expiringThisWeek.toLocaleString(),
      icon: Clock,
      tile: "bg-gradient-to-br from-[#c026d3] to-[#e879f9] text-white shadow-[0_10px_22px_-8px_rgba(217,70,239,0.65)]",
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 min-[380px]:grid-cols-2">
      {stats.map((stat) => {
        const Icon = stat.icon;
        return (
          <div key={stat.label} className={cn(LIGHT_CARD, "flex min-w-0 items-center gap-3")}>
            <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", stat.tile)}>
              <Icon className="size-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] text-workspace-muted">{stat.label}</p>
              <p className="code-numeric mt-0.5 flex items-center gap-1.5 text-[22px] font-bold leading-tight tracking-tight text-workspace-ink">
                {stat.value}
                {stat.trend && (
                  <TrendingUp className="size-4 text-emerald-500" aria-hidden="true" />
                )}
              </p>
            </div>
          </div>
        );
      })}
      </div>

      {/* All-links trend fills the column under the info cards. */}
      <div className={cn(LIGHT_CARD, "min-w-0")}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-workspace-ink">Clicks trend</p>
            <p className="mt-0.5 text-[11px] text-workspace-muted">
              {totals.covered === summary.totalLinks ? "All links" : "Available links"} · last {days} days
            </p>
          </div>
          <div className="flex shrink-0 items-start gap-4 text-right">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-workspace-muted">
                Visits
              </p>
              <p className="code-numeric text-[17px] font-bold leading-tight text-workspace-ink">
                {loading || !totals.covered ? "—" : totals.clicks.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-workspace-muted">
                Links
              </p>
              <p className="code-numeric text-[17px] font-bold leading-tight text-workspace-ink">
                {loading ? "—" : `${totals.covered}/${summary.totalLinks}`}
              </p>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="mt-3 h-[132px] animate-pulse rounded-xl bg-workspace-end/25" />
        ) : (
          <div className="mt-3 [&_svg]:h-[132px] [&_svg]:w-full">
            <ClickChart series={series} days={days} tone="light" />
          </div>
        )}
      </div>

      {/* Click to reveal/hide the analytics cards further below. */}
      <button
        type="button"
        onClick={onToggleAnalytics}
        aria-expanded={analyticsOpen}
        className="group flex w-full items-center gap-3 rounded-workspace border border-dashed border-brand-mid/60 bg-white/45 p-4 text-left backdrop-blur-sm transition-[translate,border-color,background-color] duration-200 hover:-translate-y-0.5 hover:border-brand/70 hover:bg-white/70 hover:shadow-workspace focus-visible:border-brand/70 focus-visible:bg-white/70 sm:p-5"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand to-glow text-white shadow-[0_10px_22px_-8px_rgba(217,70,239,0.65)]">
          <BarChart3 className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-workspace-ink">
            {analyticsOpen ? "Hide analytics" : "Show analytics"}
          </span>
          <span className="block truncate text-[12px] text-workspace-muted">
            {selectedLabel
              ? `Stats, chart & more for ${selectedLabel}`
              : "Stats, chart & more for your links"}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "size-5 shrink-0 text-brand-deep transition-transform duration-300",
            analyticsOpen && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Chart + top links                                                           */
/* -------------------------------------------------------------------------- */

function ChartCard({
  link,
  analytics,
  days,
  loading,
  error,
  now,
  rangePicker,
}: {
  link: ShortenedLink | null;
  analytics: LinkAnalytics | undefined;
  days: number;
  loading: boolean;
  error: string | null;
  now: number;
  rangePicker: React.ReactNode;
}) {
  if (!link) return null;
  const left = timeLeft(link, now);

  return (
    <article id="chart-card" className={cn(LIGHT_CARD, "h-full min-w-0 scroll-mt-28 overflow-hidden")}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-workspace-line pb-4 sm:pb-5">
        <div className="min-w-0 max-w-full">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <a
              href={link.shortUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="code-numeric min-w-0 max-w-full wrap-anywhere text-[16px] font-semibold tracking-tight transition-colors hover:text-brand focus-visible:text-brand sm:truncate"
            >
              {prettyShortUrl(link)}
            </a>
            <StatusBadge status={link.effectiveStatus} />
          </div>
          <p className={`mt-1 wrap-anywhere text-[13px] ${SOFT_TEXT} sm:truncate`} title={link.destinationUrl}>
            {link.destinationUrl}
          </p>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 text-[12px] text-workspace-muted">
            <span className="inline-flex items-center gap-1">
              <CalendarClock className="size-3.5" aria-hidden="true" />
              Created {relativeTime(link.createdAt)}
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 font-medium",
                left.urgent && left.expiresAt ? "text-rose-600" : left.soon ? "text-amber-600" : "text-workspace-muted",
              )}
              title={left.expiresAt ?? undefined}
            >
              <Clock className="size-3.5" aria-hidden="true" />
              {left.label}
            </span>
          </p>
        </div>

        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3 sm:gap-4">
          {analytics && (
            <>
              <Metric label="Clicks" value={analytics.totalClicks} />
              <Metric label="Unique" value={analytics.uniqueClicks} />
            </>
          )}
          {rangePicker}
          <a
            href={link.shortUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="grid size-9 place-items-center rounded-lg border border-workspace-line bg-white/50 text-brand-deep backdrop-blur-sm transition-all hover:border-brand/60 hover:bg-white/75 hover:text-brand focus-visible:border-brand/60 focus-visible:bg-white/75 focus-visible:text-brand"
            title="Open short link"
            aria-label="Open short link"
          >
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        </div>
      </header>

      <div className="pt-4 sm:pt-5">
        {loading ? (
          <div
            className="h-[216px] animate-pulse rounded-xl bg-workspace-soft/70"
            aria-busy="true"
            aria-label="Loading click chart"
          />
        ) : error ? (
          <p
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700"
          >
            {error}
          </p>
        ) : analytics && analytics.totalClicks === 0 ? (
          <div className="grid h-[168px] place-items-center text-center">
            <div>
              <span className="mx-auto grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-brand to-glow text-white shadow-[0_12px_26px_-10px_rgba(217,70,239,0.65)]">
                <MousePointerClick className="size-5" aria-hidden="true" />
              </span>
              <p className="mt-3 text-[14px] font-medium text-workspace-ink">
                No clicks in the last {days} days
              </p>
              <p className={`mt-1 text-[12px] ${SOFT_TEXT}`}>
                Share your link — visits will chart here straight away.
              </p>
            </div>
          </div>
        ) : analytics ? (
          <ClickChart series={analytics.series} days={days} tone="light" />
        ) : (
          <p className={`py-10 text-center text-[13px] ${SOFT_TEXT}`}>
            No analytics for this link yet.
          </p>
        )}
      </div>
    </article>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="text-right">
      <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-workspace-muted">{label}</p>
      <p className="code-numeric text-lg font-semibold tracking-tight">{value.toLocaleString()}</p>
    </div>
  );
}

function TopLinks({
  entries,
  totalClicks,
  loading,
  selectedId,
  onSelect,
}: {
  entries: { link: ShortenedLink; clicks: number }[];
  totalClicks: number;
  loading: boolean;
  selectedId: number | null;
  onSelect: (id: number) => void;
}) {
  const peak = Math.max(1, ...entries.map((entry) => entry.clicks));

  return (
    <section aria-labelledby="top-links-heading" className={cn(LIGHT_CARD, "flex h-full min-w-0 flex-col")}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="top-links-heading" className="text-[16px] font-semibold tracking-tight">
          Top links
        </h2>
        <span className={`text-[12px] ${SOFT_TEXT}`}>
          {loading ? "last window" : `by clicks · last window`}
        </span>
      </div>

      {entries.length === 0 ? (
        <p className={`mt-4 text-[13px] ${SOFT_TEXT}`}>{loading ? "Loading…" : "Ranking unavailable."}</p>
      ) : (
        <ul className="-mx-2 mt-4 space-y-2">
          {entries.map(({ link, clicks }) => {
            const share = totalClicks > 0 ? Math.round((clicks / totalClicks) * 100) : 0;
            const active = link.id === selectedId;
            return (
              <li key={link.id}>
                <button
                  type="button"
                  onClick={() => onSelect(link.id)}
                  aria-pressed={active}
                  className="row-highlight w-full py-3 text-left"
                >
                  <span className="flex items-center gap-2.5">
                    <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand to-glow text-white">
                      <TrendingUp className="size-3.5" aria-hidden="true" />
                    </span>
                    <span className="code-numeric min-w-0 flex-1 truncate text-[13px] font-medium">
                      {prettyShortUrl(link)}
                    </span>
                    <span className="code-numeric shrink-0 text-[13px] font-semibold">
                      {loading ? "—" : clicks.toLocaleString()}
                    </span>
                  </span>
                  <span className="mt-2 flex items-center gap-2">
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-workspace-line">
                      <span
                        className="block h-full w-full origin-left rounded-full bg-gradient-to-r from-brand to-glow transition-transform duration-300"
                        style={{ transform: `scaleX(${Math.min(1, clicks / peak)})` }}
                      />
                    </span>
                    <span className={`code-numeric w-10 shrink-0 text-right text-[11px] ${SOFT_TEXT}`}>
                      {loading ? "" : `${share}%`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Range picker                                                                */
/* -------------------------------------------------------------------------- */

function RangePicker({
  value,
  onChange,
}: {
  value: number;
  onChange: (days: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Reporting window"
      className="flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-workspace-line bg-workspace-soft/70 p-1"
    >
      {ANALYTICS_RANGES.map((range) => {
        const active = range === value;
        return (
          <button
            key={range}
            type="button"
            onClick={() => onChange(range)}
            aria-pressed={active}
            className={cn(
              "rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
              active
                ? "bg-brand text-white shadow-[0_8px_20px_-10px_rgba(145,71,255,0.9)]"
                : "text-workspace-muted hover:bg-white/70 hover:text-workspace-ink focus-visible:bg-white/70 focus-visible:text-workspace-ink",
            )}
          >
            {range}d
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Create a link                                                               */
/* -------------------------------------------------------------------------- */

function CreateLinkCard({ onCreated }: { onCreated: (link: ShortenedLink) => void }) {
  const { openUpgrade } = useAuth();
  const [url, setUrl] = React.useState("");
  const [phase, setPhase] = React.useState<"idle" | "loading" | "success">("idle");
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ShortenedLink | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [copyFailed, setCopyFailed] = React.useState(false);

  const reset = () => {
    setCopyFailed(false);
    setCopied(false);
    setResult(null);
    setPhase("idle");
    setUrl("");
    setError(null);
  };

  const handleCopy = async () => {
    if (!result) return;
    const ok = await copyToClipboard(result.shortUrl);
    setCopyFailed(!ok);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase === "loading") return;

    const normalized = normalizeUrl(url);
    if (!normalized) {
      setError(
        url.trim() === ""
          ? "Paste a URL to shorten."
          : "That doesn't look like a valid URL. Include http:// or https://.",
      );
      return;
    }

    setError(null);
    setPhase("loading");
    try {
      const link = await shortenUrl({
        url: normalized,
        ...readOptions(event.currentTarget),
      });
      setResult(link);
      setPhase("success");
      onCreated(link);
    } catch (cause) {
      setPhase("idle");
      if (cause instanceof ApiError && cause.code === "PLAN_REQUIRED") openUpgrade("plan");
      setError(cause instanceof ApiError ? cause.message : "Could not shorten the link.");
    }
  };

  return (
    <section
      id="create-link"
      aria-labelledby="create-heading"
      className={cn(LIGHT_CARD, "scroll-mt-28")}
    >
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand to-brand-soft text-white shadow-[0_10px_22px_-8px_rgba(168,85,247,0.65)]">
          <Plus className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="create-heading" className="text-[16px] font-semibold tracking-tight">
            Create a link
          </h2>
          <p className={`text-[12px] ${SOFT_TEXT}`}>Shorten a URL — it lands in your list instantly.</p>
        </div>
      </div>

      {phase === "success" && result ? (
        <div className="mt-4 flex flex-col gap-4 rounded-2xl border border-emerald-300/60 bg-emerald-50/70 p-4 backdrop-blur-sm lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[13px] font-medium text-emerald-700">
              <span className="grid size-5 place-items-center rounded-full bg-emerald-500 text-white">
                <Check className="size-3" strokeWidth={3} aria-hidden="true" />
              </span>
              Your short link is ready
            </p>
            <p aria-live="polite" className="code-numeric mt-2 wrap-anywhere text-[18px] font-semibold tracking-tight text-workspace-ink">
              <a href={result.shortUrl} target="_blank" rel="noreferrer" className="hover:underline focus-visible:underline">{stripProtocol(result.shortUrl)}</a>
            </p>
            <p className={`mt-0.5 truncate text-[12px] ${SOFT_TEXT}`} title={result.destinationUrl}>
              →{" "}
              {result.destinationUrl.length > 35
                ? `${result.destinationUrl.slice(0, 35)}...`
                : result.destinationUrl}
            </p>
            {copyFailed && <p role="alert" className="text-sm text-rose-700">Clipboard blocked. Copy the link above manually.</p>}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant={copied ? "default" : "gradient"}
              onClick={handleCopy}
              className={cn(copied && "bg-emerald-600 hover:bg-emerald-600")}
            >
              {copied ? (
                <>
                  <Check className="size-4" aria-hidden="true" /> Copied
                </>
              ) : (
                <>
                  <Copy className="size-4" aria-hidden="true" /> Copy
                </>
              )}
            </Button>
            <QrCodeDialog id={result.id}
              url={result.shortUrl}
              label={result.shortCode}
              triggerClassName="grid h-10 min-w-10 place-items-center rounded-xl border border-workspace-line bg-white/60 px-4 text-brand-deep backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-brand/60 hover:bg-white/80 focus-visible:border-brand/60 focus-visible:bg-white/80"
            />
            <button
              type="button"
              onClick={reset}
              className="inline-flex h-10 items-center rounded-xl border border-workspace-line bg-gradient-to-r from-brand/18 to-glow/18 px-4 text-sm font-medium text-brand-deep backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:from-brand/28 hover:to-glow/28 hover:text-workspace-ink focus-visible:from-brand/28 focus-visible:to-glow/28 focus-visible:text-workspace-ink"
            >
              Create another
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-4 grid grid-cols-1 items-start gap-x-3 gap-y-1.5 lg:grid-cols-[minmax(0,1fr)_auto]"
        >
          <label htmlFor="create-url" className="text-[13px] font-medium text-workspace-ink/80 lg:col-start-1 lg:row-start-1">
            Destination URL
          </label>
          <div className="relative min-w-0 lg:col-start-1 lg:row-start-2">
            <Link2
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-workspace-placeholder"
              aria-hidden="true"
            />
            <input
              id="create-url"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                if (error) setError(null);
              }}
              placeholder="https://example.com/a/very/long/page"
              autoComplete="url"
              inputMode="url"
              spellCheck={false}
              aria-invalid={Boolean(error)}
              disabled={phase === "loading"}
              className="workspace-field h-10 w-full pl-10 pr-3.5 transition-colors disabled:opacity-50"
            />
          </div>
          {error && (
            <p role="alert" className="text-[12px] text-rose-600 lg:col-start-1 lg:row-start-3">
              {error}
            </p>
          )}
          <Button
            type="submit"
            variant="gradient"
            disabled={phase === "loading"}
            className="mt-1.5 h-10 w-full px-6 lg:col-start-2 lg:row-start-2 lg:mt-0 lg:w-auto"
          >
            {phase === "loading" ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Creating…
              </>
            ) : (
              <>
                <Link2 className="size-4" aria-hidden="true" /> Shorten URL
              </>
            )}
          </Button>
          <LinkOptions light />
        </form>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Expiring soon + plan usage                                                  */
/* -------------------------------------------------------------------------- */

function ExpiringSoonCard({ links, now }: { links: ShortenedLink[]; now: number }) {
  return (
    <section aria-labelledby="expiring-heading" className={cn(LIGHT_CARD, "flex h-full min-w-0 flex-col")}>
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#c026d3] to-[#e879f9] text-white shadow-[0_10px_22px_-8px_rgba(217,70,239,0.65)]">
          <Clock className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="expiring-heading" className="text-[16px] font-semibold tracking-tight">
            Expiring soon
          </h2>
          <p className={`text-[12px] ${SOFT_TEXT}`}>Soonest deadlines first.</p>
        </div>
      </div>

      {links.length === 0 ? (
        <div className="mt-4 flex flex-1 items-center gap-2.5 rounded-2xl border border-dashed border-workspace-line bg-workspace-soft/70 px-4 py-3.5">
          <CalendarCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <p className={`text-[13px] leading-relaxed ${SOFT_TEXT}`}>
            No active links have an upcoming expiration.
          </p>
        </div>
      ) : (
        <ul className="-mx-2 mt-4 space-y-2">
          {links.slice(0, 4).map((link) => {
            const left = timeLeft(link, now);
            return (
              <li
                key={link.id}
                className="flex items-center gap-3 rounded-workspace border border-workspace-line bg-white/55 px-2 py-3 backdrop-blur-sm"
              >
                <span className="min-w-0 flex-1">
                  <span className="code-numeric block truncate text-[13px] font-medium">
                    {prettyShortUrl(link)}
                  </span>
                  <span className={`block truncate text-[11px] ${SOFT_TEXT}`}>
                    {new Date(link.expiresAt as string).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </span>
                </span>
                <span
                  className={cn(
                    "code-numeric inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    left.urgent
                      ? "bg-rose-50 text-rose-600"
                      : left.soon
                        ? "bg-amber-50 text-amber-700"
                        : "bg-workspace-soft/70 text-workspace-muted",
                  )}
                >
                  <Clock className="size-3" aria-hidden="true" />
                  {left.label}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function PlanUsageCard({
  user,
  summary,
  quota,
  onUpgrade,
}: {
  user: UserProfile;
  summary: UsageSummary | null;
  quota: QuotaState | null;
  onUpgrade: () => void;
}) {
  const isPaid = user.planTier === "PAID";

  return (
    <section aria-labelledby="plan-heading" className={cn(LIGHT_CARD, "h-full min-w-0")}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand to-glow text-white shadow-[0_10px_22px_-8px_rgba(217,70,239,0.7)]">
          <Sparkles className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id="plan-heading" className="text-[16px] font-semibold tracking-tight">
            Plan &amp; usage
          </h2>
          <p className={`text-[12px] ${SOFT_TEXT}`}>
            {isPaid
              ? "Paid plan — thank you!"
              : "Free plan limits. Upgrade for custom aliases & breakdowns."}
          </p>
        </div>
        <span
          className={cn(
            "ml-auto rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide",
            isPaid
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-workspace-line bg-workspace-soft/70 text-workspace-muted",
          )}
        >
          {user.planTier}
        </span>
      </div>

      {quota && (
        <div className="mt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
            <span className="font-medium">Links used</span>
            <span className={cn(!quota.unlimited && "code-numeric", SOFT_TEXT)}>
              {quota.unlimited ? "Unlimited links" : `${quota.used} of ${quota.limit}`}
            </span>
          </div>
          {!quota.unlimited && (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={quota.limit}
              aria-valuenow={quota.used}
              aria-label={`${quota.used} of ${quota.limit} links used`}
              className="mt-1.5 h-2 overflow-hidden rounded-full bg-workspace-line"
            >
              <div
                className="h-full w-full origin-left rounded-full bg-gradient-to-r from-brand to-glow transition-transform duration-300"
                style={{ transform: `scaleX(${quota.ratio})` }}
              />
            </div>
          )}
          {quota.status === "exhausted" && (
            <p
              role="alert"
              className="mt-2.5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-medium text-rose-700"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{quota.message}</span>
            </p>
          )}
          {quota.status === "last" && (
            <p className="mt-2 text-[12px] font-medium text-amber-700">{quota.message}</p>
          )}
        </div>
      )}

      {summary && (
        <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
          <PlanFigure label="Created (30d)" value={summary.createdLast30Days} />
          <PlanFigure label="Aliases" value={summary.customAliases} />
          <PlanFigure label="Expired" value={summary.expiredLinks} />
        </dl>
      )}

      {isPaid ? (
        <p className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[13px] font-medium text-emerald-700">
          <BadgeCheck className="size-4 shrink-0" aria-hidden="true" />
          Paid plan active
        </p>
      ) : (
        <Button variant="gradient" className="mt-4 w-full" onClick={onUpgrade}>
          <Sparkles className="size-4" aria-hidden="true" />
          Upgrade plan
        </Button>
      )}
    </section>
  );
}

function PlanFigure({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-0 rounded-xl border border-workspace-line bg-white/55 px-2 py-2.5 backdrop-blur-sm">
      <dd className="code-numeric text-lg font-semibold tracking-tight">{value}</dd>
      <dt className="mt-0.5 truncate text-[11px] text-workspace-muted">{label}</dt>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Links list                                                                  */
/* -------------------------------------------------------------------------- */

function LinkList({
  onChange, onAnalytics,
  links,
  rows,
  selectedId,
  days,
  loading,
  onSelect,
}: {
  links: ShortenedLink[];
  onChange: (message: string) => void;
  onAnalytics: (id: number) => void;
  rows: Record<number, LinkAnalytics>;
  selectedId: number | null;
  days: number;
  loading: boolean;
  onSelect: (id: number) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [copiedId, setCopiedId] = React.useState<number | null>(null);
  const [copyFailed, setCopyFailed] = React.useState(false);
  const [showAll, setShowAll] = React.useState(false);

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return links;
    return links.filter(
      (link) =>
        link.shortUrl.toLowerCase().includes(needle) ||
        link.destinationUrl.toLowerCase().includes(needle) ||
        link.shortCode.toLowerCase().includes(needle),
    );
  }, [links, query]);

  // Collapsed by default: just the first two links, arrow reveals the rest.
  const visible = showAll ? filtered : filtered.slice(0, 2);

  const handleCopy = async (link: ShortenedLink) => {
    const ok = await copyToClipboard(link.shortUrl);
    setCopyFailed(!ok);
    if (ok) {
      setCopiedId(link.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    }
  };

  return (
    <section
      id="links-list"
      aria-labelledby="links-heading"
      className={cn(
        LIGHT_CARD,
        "flex min-w-0 scroll-mt-28 flex-col xl:absolute xl:inset-0",
      )}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="links-heading" className="text-[18px] font-semibold tracking-tight">
            Your links
          </h2>
          <p className={`text-[13px] ${SOFT_TEXT}`}>
            {links.length} link{links.length === 1 ? "" : "s"} · click one to chart it below
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-workspace-placeholder"
            aria-hidden="true"
          />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setShowAll(false);
            }}
            placeholder="Search links…"
            aria-label="Search links"
            spellCheck={false}
            className="workspace-field h-9 w-full pl-9 pr-3 transition-colors"
          />
        </div>
      </div>

      {copyFailed && <p role="alert" className="mt-2 shrink-0 text-sm text-rose-700">Clipboard blocked. Open link details to copy the URL manually.</p>}
      {filtered.length === 0 ? (
        <p className={`mt-4 flex flex-1 items-center justify-center rounded-2xl border border-dashed border-workspace-line px-4 py-6 text-center text-[13px] wrap-anywhere ${SOFT_TEXT}`}>
          {links.length === 0
            ? "No links yet — create your first one above."
            : `No links match “${query.trim()}”.`}
        </p>
      ) : (
        <div className="-mx-2 mt-3 flex min-h-0 flex-col xl:flex-1">
          <ul
            className={cn(
              "link-list-scroll min-h-0 space-y-2 py-1.5 pr-1.5 xl:flex-1 xl:overflow-y-auto",
              showAll && "max-h-[320px] overflow-y-auto xl:max-h-none",
            )}
          >
          {visible.map((link) => {
            const analytics = rows[link.id];
            const active = link.id === selectedId;
            const copied = copiedId === link.id;

            return (
              <li
                key={link.id}
                data-selected={active}
                className="row-highlight flex items-center gap-2.5 py-2"
              >
                <button
                  type="button"
                  onClick={() => onSelect(link.id)}
                  aria-pressed={active}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="code-numeric min-w-0 max-w-full truncate text-[15px] font-semibold tracking-tight">
                      {prettyShortUrl(link)}
                    </span>
                    <StatusBadge status={link.effectiveStatus} />
                    {link.customAlias && (
                      <span className="shrink-0 rounded-full bg-brand/12 px-2 py-0.5 text-[11px] font-medium text-brand">
                        Custom alias
                      </span>
                    )}
                  </span>

                  <span className="mt-1 flex items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[13px] ${SOFT_TEXT}`} title={link.destinationUrl}>
                        {link.destinationUrl}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-workspace-muted">
                        <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                          <MousePointerClick className="size-3.5 text-workspace-muted" aria-hidden="true" />
                          <strong className="code-numeric font-semibold text-workspace-ink">
                            {loading ? "—" : (analytics?.totalClicks ?? "—")}
                          </strong>
                          clicks
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                          <Users className="size-3.5 text-workspace-muted" aria-hidden="true" />
                          <strong className="code-numeric font-semibold text-workspace-ink">
                            {loading ? "—" : (analytics?.uniqueClicks ?? "—")}
                          </strong>
                          unique
                        </span>
                      </span>
                    </span>

                    <span className="hidden shrink-0 2xl:block" aria-hidden={loading || !analytics}>
                      {loading || !analytics ? (
                        <span className="block h-[30px] w-32 animate-pulse rounded-md bg-workspace-soft/70" />
                      ) : (
                        <ClickChart series={analytics.series} days={days} compact tone="light" />
                      )}
                    </span>
                  </span>
                </button>

                <div className="flex shrink-0 flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopy(link)}
                    aria-label={`Copy ${prettyShortUrl(link)}`}
                    title={copied ? "Copied!" : "Copy short link"}
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-lg border transition-all",
                      copied
                        ? "border-emerald-300 bg-emerald-50 text-emerald-600"
                        : "border-workspace-line bg-white/50 text-brand-deep backdrop-blur-sm hover:border-brand/60 hover:bg-white/75 hover:text-brand focus-visible:border-brand/60 focus-visible:bg-white/75 focus-visible:text-brand",
                    )}
                  >
                    {copied ? (
                      <Check className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <LinkActions
                    link={link}
                    onChange={onChange}
                    onAnalytics={onAnalytics}
                    triggerClassName="size-8"
                  />
                </div>
              </li>
            );
          })}
          </ul>

          {filtered.length > 2 && (
            <div className="mt-2.5 flex shrink-0 justify-center">
              <button
                type="button"
                onClick={() => setShowAll((value) => !value)}
                aria-expanded={showAll}
                className="inline-flex items-center gap-1.5 rounded-full border border-workspace-line bg-white/55 px-4 py-1.5 text-[13px] font-medium text-brand-deep backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-brand/60 hover:bg-white/80 hover:text-workspace-ink focus-visible:border-brand/60 focus-visible:bg-white/80 focus-visible:text-workspace-ink"
              >
                {showAll ? "Show less" : "Show all"}
                <ChevronDown
                  className={cn("size-4 transition-transform duration-300", showAll && "rotate-180")}
                  aria-hidden="true"
                />
              </button>
            </div>
          )}
        </div>
      )}

    </section>
  );
}

/**
 * The selected link's numbers as a line of four cards *below* the links
 * section — they swap (with a fade) whenever a different link is picked.
 */
function SelectedLinkStrip({
  link,
  analytics,
  days,
  loading,
  now,
}: {
  link: ShortenedLink;
  analytics: LinkAnalytics | undefined;
  days: number;
  loading: boolean;
  now: number;
}) {
  const reduceMotion = useHydratedReducedMotion();
  const left = timeLeft(link, now);

  const cards: {
    icon: React.ComponentType<{ className?: string }>;
    tile: string;
    label: string;
    value: string;
    sub: string;
    numeric?: boolean;
    valueClassName?: string;
  }[] = [
    {
      icon: MousePointerClick,
      tile: "bg-gradient-to-br from-brand to-glow text-white",
      label: "Total clicks",
      value: loading ? "—" : (analytics?.totalClicks ?? "—").toLocaleString(),
      sub: `Last ${days} days`,
      numeric: true,
    },
    {
      icon: Users,
      tile: "bg-gradient-to-br from-brand-mid to-[#ec4899] text-white",
      label: "Unique visits",
      value: loading ? "—" : (analytics?.uniqueClicks ?? "—").toLocaleString(),
      sub: analytics ? `${analytics.uniqueWindowSeconds / 3600}h visit window` : "Per-link estimate",
      numeric: true,
    },
    {
      icon: CalendarClock,
      tile: "bg-gradient-to-br from-brand to-brand-soft text-white",
      label: "Created",
      value: relativeTime(link.createdAt),
      sub: formatDate(link.createdAt),
    },
    {
      icon: Clock,
      tile: "bg-gradient-to-br from-[#c026d3] to-[#e879f9] text-white",
      label: "Expires",
      value: left.label,
      sub: left.expiresAt ? formatDate(left.expiresAt) : "No expiry scheduled",
      valueClassName:
        left.urgent && left.expiresAt
          ? "text-rose-600"
          : left.soon
            ? "text-amber-600"
            : undefined,
    },
  ];

  return (
    <motion.section
      key={link.id}
      aria-label="Selected link details"
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="mb-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 px-0.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/60">
          Selected link
        </p>
        <p className="code-numeric min-w-0 truncate text-[13px] font-medium text-white">
          {prettyShortUrl(link)}
        </p>
        <StatusBadge status={link.effectiveStatus} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className={cn(LIGHT_CARD, "flex min-w-0 items-center gap-3")}
            >
              <span
                className={cn(
                  "grid size-10 shrink-0 place-items-center rounded-xl shadow-[0_10px_22px_-8px_rgba(168,85,247,0.6)]",
                  card.tile,
                )}
              >
                <Icon className="size-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[12px] text-workspace-muted">{card.label}</p>
                <p
                  className={cn(
                    "text-base font-bold leading-tight tracking-tight text-workspace-ink sm:text-lg",
                    card.numeric && "code-numeric",
                    card.valueClassName,
                  )}
                  title={card.value}
                >
                  {card.value}
                </p>
                <p className="truncate text-[11px] text-workspace-secondary">{card.sub}</p>
              </div>
            </div>
          );
        })}
      </div>
    </motion.section>
  );
}

function StatusBadge({ status }: { status?: string }) {
  if (!status) return null;

  const tone =
    status === "ACTIVE"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : status === "EXPIRED"
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : status === "DISABLED"
          ? "border-workspace-line bg-workspace-soft text-workspace-muted"
          : "border-rose-200 bg-rose-50 text-rose-700";

  const label = status.charAt(0) + status.slice(1).toLowerCase();

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
        tone,
      )}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {label}
    </span>
  );
}

function EmptyWorkspace() {
  return (
    <div className={cn(LIGHT_CARD, "grid place-items-center text-center")}>
      <span className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-brand to-glow text-white shadow-[0_12px_26px_-10px_rgba(217,70,239,0.7)]">
        <Link2 className="size-6" aria-hidden="true" />
      </span>
      <p className="mt-4 text-[17px] font-semibold text-workspace-ink">No links yet</p>
      <p className={`mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed ${SOFT_TEXT}`}>
        Create your first short link in the panel above — its clicks will be
        charted here as soon as people visit it.
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Advanced breakdowns (paid)                                                  */
/* -------------------------------------------------------------------------- */

const BREAKDOWNS: { key: keyof AdvancedAnalytics; label: string }[] = [
  { key: "countries", label: "Countries" },
  { key: "devices", label: "Devices" },
  { key: "operatingSystems", label: "Operating systems" },
  { key: "browsers", label: "Browsers" },
  { key: "referrers", label: "Referrers" },
];

function AdvancedSection({
  allowed,
  days,
  advanced,
  error,
  linkLabel,
  onUpgrade,
}: {
  allowed: boolean;
  days: number;
  advanced: AdvancedAnalytics | null;
  error: string | null;
  linkLabel: string | null;
  onUpgrade: () => void;
}) {
  if (!allowed) {
    return (
      <section aria-labelledby="advanced-heading">
        <div className={cn(LIGHT_CARD, "border-brand/30")}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-xl">
              <h2
                id="advanced-heading"
                className="flex items-center gap-2 text-[18px] font-semibold tracking-tight"
              >
                <Lock className="size-4 text-brand" aria-hidden="true" />
                Advanced breakdowns
              </h2>
              <p className={`mt-1.5 text-sm leading-relaxed ${SOFT_TEXT}`}>
                Country, device, operating system, browser and referrer
                breakdowns are unavailable on your current plan.
              </p>
            </div>
            <Button variant="gradient" onClick={onUpgrade}>
              <Sparkles className="size-4" aria-hidden="true" />
              Choose your tier
            </Button>
          </div>

          <ul className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {BREAKDOWNS.map((entry) => (
              <li
                key={entry.key}
                className="rounded-xl border border-dashed border-workspace-line bg-workspace-soft/70 px-3 py-3 text-center text-[13px] text-workspace-muted"
              >
                {entry.label}
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="advanced-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="advanced-heading" className="text-[20px] font-semibold tracking-tight text-white">
            Advanced breakdowns
          </h2>
          <p className="mt-0.5 text-sm text-white/70">
            {linkLabel ? <>For <span className="code-numeric font-medium text-white">{linkLabel}</span> · </> : null}
            Last {days} days
          </p>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700"
        >
          {error}
        </p>
      )}

      {!error && !advanced && (
        <div className="mt-4 flex items-center gap-2 text-sm text-white/80">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading breakdowns…
        </div>
      )}

      {advanced && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {BREAKDOWNS.map((entry) => (
            <BreakdownCard
              key={entry.key}
              label={entry.label}
              entries={advanced[entry.key] as BreakdownEntry[]}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function BreakdownCard({
  label,
  entries,
}: {
  label: string;
  entries: BreakdownEntry[];
}) {
  const peak = Math.max(1, ...entries.map((entry) => entry.clicks));

  return (
    <div className={LIGHT_CARD}>
      <h3 className="text-[10px] font-medium uppercase tracking-[0.14em] text-workspace-muted">{label}</h3>

      {entries.length === 0 ? (
        <p className={`mt-3 text-[13px] ${SOFT_TEXT}`}>No data yet</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {entries.slice(0, 5).map((entry) => (
            <li key={entry.value}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[13px] text-workspace-ink/80" title={entry.value}>
                  {entry.value}
                </span>
                <span className="code-numeric shrink-0 text-[12px] text-workspace-muted">
                  {entry.clicks.toLocaleString()}
                </span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-workspace-line">
                <div
                  className="h-full w-full origin-left rounded-full bg-gradient-to-r from-brand to-brand-soft transition-transform duration-300"
                  style={{ transform: `scaleX(${Math.min(1, entry.clicks / peak)})` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
