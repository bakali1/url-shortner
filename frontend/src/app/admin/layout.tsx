"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Flag, History, LayoutGrid, Link2, Users } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import GoBackButton from "@/components/GoBackButton";
import Navbar, { BrandMark, ProfileMenu } from "@/components/Navbar";
import { Button } from "@/components/ui/button";

const pages = [
  ["/admin", "Overview", LayoutGrid],
  ["/admin/users", "Users", Users],
  ["/admin/links", "Links", Link2],
  ["/admin/reports", "Abuse reports", Flag],
  ["/admin/audit", "Audit history", History],
] as const;

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { status, user, openAuth, signOut } = useAuth();
  const path = usePathname();
  if (user?.role !== "ADMIN")
    return (
      <>
        <Navbar />
        <main className="admin-backdrop min-h-dvh bg-cover bg-fixed bg-center pb-16 pt-28">
          <div className="page-shell">
            <GoBackButton />
            <section className="workspace-card mx-auto mt-4 max-w-md space-y-4 p-4 text-center sm:p-5">
              {status === "loading" ? (
                <p role="status">Checking access…</p>
              ) : (
                <>
                  <h1 className="text-xl font-semibold">Administrator access required</h1>
                  {user ? (
                    <Link className="block underline" href="/dashboard">
                      Back to dashboard
                    </Link>
                  ) : (
                    <Button onClick={() => openAuth("signin")}>Sign in</Button>
                  )}
                </>
              )}
            </section>
          </div>
        </main>
      </>
    );

  return (
    <div className="min-h-dvh bg-ink bg-[radial-gradient(ellipse_at_68%_0%,#302058,transparent_60%)] text-white">
      <header className="relative z-20 border-b border-hairline bg-ink/95">
        <div className="page-shell flex flex-wrap items-center justify-between gap-x-3">
          <div className="flex h-16 items-center gap-2.5 min-[1152px]:h-[76px]">
            <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <BrandMark className="size-8" />
              Shortly
            </Link>
            <span className="hidden rounded-md border border-violet-300/20 bg-violet-400/10 px-2 py-1 text-[11px] font-semibold text-violet-200 min-[360px]:block">
              Admin
            </span>
          </div>
          <nav
            aria-label="Administration"
            className="order-last grid w-full grid-cols-5 sm:flex sm:justify-center sm:gap-5 min-[1152px]:order-none min-[1152px]:w-auto min-[1152px]:self-stretch xl:gap-7"
          >
            {pages.map(([href, name, Icon]) => (
              <Link
                key={href}
                href={href}
                aria-label={name}
                aria-current={path === href ? "page" : undefined}
                className="relative flex flex-col items-center justify-center gap-1 py-3 text-[11px] font-medium text-admin-muted transition-colors hover:text-white focus-visible:text-white aria-[current=page]:text-violet-200 sm:flex-row sm:gap-2 sm:py-4 sm:text-sm"
              >
                <Icon className="size-[17px]" aria-hidden="true" />
                <span className="sm:hidden">
                  {name === "Abuse reports" ? "Reports" : name.split(" ")[0]}
                </span>
                <span className="hidden sm:inline">{name}</span>
                {path === href && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-violet-400 shadow-[0_-2px_14px_#ac80ff]" />
                )}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2 sm:gap-4">
            <GoBackButton fallback={path === "/admin" ? "/dashboard" : "/admin"} />
            <ProfileMenu compact user={user} onSignOut={() => void signOut()} />
          </div>
        </div>
      </header>
      <main
        key={user.id}
        className={`page-shell pb-12 ${path === "/admin" ? "" : "pt-8"}`}
      >
        {children}
      </main>
    </div>
  );
}
