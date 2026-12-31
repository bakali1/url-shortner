"use client";

import { getUsage } from "@/services/api";
import { useResource } from "@/lib/useResource";
import { Failure } from "./Workspace";

import * as React from "react";
import {
  BadgeCheck,
  KeyRound,
  Loader2,
  Lock,
  Save,
  ShieldCheck,
  UserRound,
} from "lucide-react";

import {
  ApiError,
  changePassword,
  confirmEmailChange,
  formatDate,
  updateProfile,
  type UserProfile,
} from "@/services/api";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { VerificationCodeInput } from "@/components/ui/verification-code-input";
import { cn } from "@/lib/utils";

const LIGHT_LABEL = "text-workspace-ink/80";
const ERROR_BOX =
  "rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] leading-relaxed text-rose-700";
const NOTICE_BOX =
  "rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-[13px] leading-relaxed text-emerald-700";

function initialsOf(user: UserProfile): string {
  const source = user.displayName?.trim() || user.email;
  const parts = source.split(/[\s@]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/**
 * Account page, modelled on a social profile: a cover + avatar intro card
 * on the left, and one natural settings card on the right where the profile
 * and password can be edited inline. All changes still go through the same
 * backend calls as before.
 */
export default function AccountPanel({ user }: { user: UserProfile }) {
  const displayName = user.displayName?.trim() || "Your account";

  return (
    <section id="account" aria-labelledby="account-heading" className="scroll-mt-24">
      <div>
        <h2
          id="account-heading"
          className="text-[22px] font-semibold tracking-[-0.025em] text-white"
        >
          Account
        </h2>
        <p className="mt-1 text-sm text-white/70">
          Your profile and security settings, all in one place.
        </p>
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* -------------------------------------------------- profile intro */}
        <div className="workspace-card overflow-hidden">
          <div
            aria-hidden="true"
            className="h-20 bg-gradient-to-r from-brand via-brand-mid to-glow"
          />
          <div className="px-4 pb-4 sm:px-5 sm:pb-5">
            <span className="-mt-8 grid size-16 place-items-center rounded-full bg-gradient-to-br from-brand-soft to-glow text-xl font-bold text-white ring-4 ring-white/80">
              {initialsOf(user)}
            </span>

            <p className="mt-2.5 wrap-anywhere text-[17px] font-semibold tracking-tight text-workspace-ink">
              {displayName}
            </p>
            <p className="break-all text-[13px] text-workspace-secondary">{user.email}</p>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
                  user.planTier === "PAID"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-workspace-line bg-white/60 text-workspace-secondary",
                )}
              >
                {user.planTier} plan
              </span>
              {user.emailVerified ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <BadgeCheck className="size-3.5" aria-hidden="true" />
                  Verified
                </span>
              ) : (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                  Not verified
                </span>
              )}
            </div>

            <dl className="mt-3 border-t border-workspace-line">
              <DetailRow label="Display name" value={user.displayName?.trim() || "Not set"} />
              <DetailRow label="Email" value={user.email} />
              {user.pendingEmail && (
                <DetailRow label="Pending email" value={user.pendingEmail} />
              )}
              <DetailRow label="Role" value={user.role} />
              <DetailRow label="Member since" value={formatDate(user.createdAt)} />
            </dl>
            <Subscription />

          </div>
        </div>

        {/* --------------------------------------------------- settings card */}
        <div className="workspace-card p-4 sm:p-5">
          <ProfileForm
            key={`${user.email}|${user.displayName ?? ""}|${user.pendingEmail ?? ""}`}
            user={user}
          />

          <hr className="my-6 border-workspace-line" />

          <PasswordForm />
        </div>
      </div>
    </section>
  );
}

function Subscription() {
  const { plan, openUpgrade } = useAuth();
  const { data, error, reload } = useResource(getUsage);
  return (
    <section className="mt-4 border-t border-workspace-line pt-4 text-sm">
      <h3 className="font-semibold">Subscription &amp; usage</h3>
      {plan && <dl>
        <DetailRow label="Plan" value={`${plan.plan}${plan.active ? " · Active" : ""}`} />
        {plan.startedAt && <DetailRow label="Started" value={formatDate(plan.startedAt)} />}
        {plan.active && <DetailRow label="Ends" value={plan.endsAt ? formatDate(plan.endsAt) : "No end date"} />}
        <DetailRow label="Custom aliases" value={plan.entitlements.customAliases ? "Yes" : "No"} />
        <DetailRow label="Password protection" value={plan.entitlements.passwordProtection ? "Yes" : "No"} />
        <DetailRow label="Advanced analytics" value={plan.entitlements.advancedAnalytics ? "Yes" : "No"} />
        <DetailRow label="Ad-free redirects" value={plan.entitlements.adFreeRedirects ? "Yes" : "No"} />
      </dl>}
      {error ? <Failure error={error} retry={reload} /> : data ? (
        <p className="my-3">{data.used} links used · {data.unlimited ? "Unlimited" : `${data.remaining} remaining of ${data.limit}`}</p>
      ) : <p role="status">Loading quota…</p>}
      <Button variant="gradient" onClick={() => openUpgrade("plan")}>Compare plans</Button>
    </section>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-workspace-line py-2 last:border-b-0">
      <dt className="shrink-0 text-[12px] font-medium text-workspace-secondary">{label}</dt>
      <dd className="min-w-0 truncate text-right text-[13px] font-medium text-workspace-ink" title={value}>
        {value}
      </dd>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Profile                                                                     */
/* -------------------------------------------------------------------------- */

function ProfileForm({ user }: { user: UserProfile }) {
  const { updateUser } = useAuth();

  const [displayName, setDisplayName] = React.useState(user.displayName ?? "");
  const [email, setEmail] = React.useState(user.email);
  const [pendingEmail, setPendingEmail] = React.useState<string | null>(
    user.pendingEmail ?? null,
  );
  const [code, setCode] = React.useState("");
  const [codeInvalid, setCodeInvalid] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);

  const dirty =
    displayName.trim() !== (user.displayName ?? "").trim() ||
    email.trim() !== user.email;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || !dirty) return;

    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      /* Only a profile the backend itself returned is adopted, so the navbar
         chip and these fields pick the change up without a reload. */
      const profile = await updateProfile({ email, displayName });
      updateUser(profile);
      setDisplayName(profile.displayName ?? "");
      setEmail(profile.email);
      setPendingEmail(profile.pendingEmail ?? null);
      setCode("");
      setCodeInvalid(false);
      setNotice(
        profile.pendingEmail
          ? `We sent a 6-digit code to ${profile.pendingEmail}. Enter it below to confirm your new email.`
          : "Profile saved.",
      );
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Your profile could not be updated.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async () => {
    if (confirming || !pendingEmail) return;

    setError(null);
    setNotice(null);
    setConfirming(true);
    try {
      const profile = await confirmEmailChange(code);
      updateUser(profile);
      setEmail(profile.email);
      setPendingEmail(null);
      setCode("");
      setCodeInvalid(false);
      setNotice("Email confirmed.");
    } catch (cause) {
      setCodeInvalid(true);
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Your email could not be confirmed.",
      );
    } finally {
      setConfirming(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-workspace-ink">
        <UserRound className="size-4 text-brand" aria-hidden="true" />
        Personal information
      </h3>
      <p className="mt-1 text-[13px] text-workspace-secondary">
        Update your name or email — saving a new email sends a confirmation code.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="profile-name" className={LIGHT_LABEL}>
            Display name{" "}
            <span className="font-normal text-workspace-secondary">(optional)</span>
          </Label>
          <Input
            id="profile-name"
            autoComplete="name"
            maxLength={80}
            placeholder="Alex"
            value={displayName}
            onChange={(event) => {
              setDisplayName(event.target.value);
              setNotice(null);
            }}
            className="workspace-field"
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="profile-email" className={LIGHT_LABEL}>
            Email
          </Label>
          <Input
            id="profile-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setNotice(null);
            }}
            required
            className="workspace-field"
          />
        </div>
      </div>

      {pendingEmail && (
        <div className="mt-4 rounded-workspace border border-workspace-line bg-white/50 p-4 sm:p-5 backdrop-blur-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <Label htmlFor="profile-code" className={cn(LIGHT_LABEL, "min-w-0 wrap-anywhere")}>
              Code sent to {pendingEmail}
            </Label>
            <span className="shrink-0 text-[12px] text-workspace-secondary">
              You can paste the whole code
            </span>
          </div>
          <VerificationCodeInput
            id="profile-code"
            value={code}
            onChange={(value) => {
              setCode(value);
              setCodeInvalid(false);
              setError(null);
            }}
            disabled={confirming}
            invalid={codeInvalid}
            tone="light"
            autoFocus
            className="mt-2.5 max-w-md"
          />
          <Button
            type="button"
            variant="default"
            onClick={() => void handleConfirm()}
            disabled={confirming || code.length !== 6}
            className="mt-3"
          >
            {confirming && <Loader2 className="size-4 animate-spin" />}
            Confirm new email
          </Button>
        </div>
      )}

      {error && (
        <p role="alert" className={`mt-4 ${ERROR_BOX}`}>
          {error}
        </p>
      )}

      {notice && !error && (
        <p role="status" className={`mt-4 ${NOTICE_BOX}`}>
          {notice}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="gradient"
          disabled={submitting || !dirty}
        >
          {submitting && <Loader2 className="size-4 animate-spin" />}
          <Save className="size-4" aria-hidden="true" />
          Save changes
        </Button>
        {!dirty && !pendingEmail && (
          <span className="text-[12px] text-workspace-secondary">Nothing to save yet</span>
        )}
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------------- */
/* Password                                                                    */
/* -------------------------------------------------------------------------- */

function PasswordForm() {
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const ready =
    currentPassword.length > 0 && newPassword.length > 0 && !submitting;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ready) return;

    setError(null);
    setSaved(false);

    if (newPassword !== confirmPassword) {
      setError("Both new passwords must match.");
      return;
    }

    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSaved(true);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Your password could not be changed.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-workspace-ink">
        <ShieldCheck className="size-4 text-brand" aria-hidden="true" />
        Security
      </h3>
      <p className="mt-1 text-[13px] text-workspace-secondary">
        Change your password to keep your account secure.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="password-current" className={LIGHT_LABEL}>
            Current password
          </Label>
          <Input
            id="password-current"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            value={currentPassword}
            onChange={(event) => {
              setCurrentPassword(event.target.value);
              setSaved(false);
            }}
            required
            className="workspace-field"
          />
        </div>

        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <Label htmlFor="password-new" className={LIGHT_LABEL}>
              New password
            </Label>
            <span className="text-[12px] text-workspace-secondary">8–72 characters</span>
          </div>
          <Input
            id="password-new"
            type="password"
            autoComplete="new-password"
            placeholder="••••••••"
            minLength={8}
            maxLength={72}
            value={newPassword}
            onChange={(event) => {
              setNewPassword(event.target.value);
              setSaved(false);
            }}
            required
            className="workspace-field"
          />
        </div>

        <div className="grid gap-1.5 sm:col-span-2 lg:max-w-[calc(50%-0.5rem)]">
          <Label htmlFor="password-confirm" className={LIGHT_LABEL}>
            Confirm new password
          </Label>
          <Input
            id="password-confirm"
            type="password"
            autoComplete="new-password"
            placeholder="••••••••"
            minLength={8}
            maxLength={72}
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              setSaved(false);
            }}
            required
            className="workspace-field"
          />
        </div>
      </div>

      {error && (
        <p role="alert" className={`mt-4 ${ERROR_BOX}`}>
          {error}
        </p>
      )}

      {saved && !error && (
        <p
          role="status"
          className={`mt-4 flex items-start gap-2 ${NOTICE_BOX}`}
        >
          <BadgeCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden="true" />
          Password changed.
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button type="submit" variant="default" disabled={!ready}>
          {submitting && <Loader2 className="size-4 animate-spin" />}
          <Lock className="size-4" aria-hidden="true" />
          Change password
        </Button>
        <span className="inline-flex items-center gap-1.5 text-[12px] text-workspace-secondary">
          <KeyRound className="size-3.5" aria-hidden="true" />
          Use a unique password
        </span>
      </div>
    </form>
  );
}
