"use client";

import { useState } from "react";
import { errorMessage } from "@/services/api";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from "./ui/dialog";

export const glass = "workspace-card p-4 sm:p-5";
export const field =
  "min-w-0 rounded-xl border border-workspace-line bg-white/75 px-3 py-2 text-sm text-workspace-ink focus:border-brand";
export const action =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-workspace-line bg-white/60 px-3 py-2 text-sm font-medium text-brand-deep transition-colors hover:bg-white disabled:opacity-50";

export function Pagination({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (n: number) => void;
}) {
  if (pages <= 1 && !page) return null;
  return (
    <nav
      aria-label="Pages"
      className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm"
    >
      <button className={action} disabled={!page} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span>
        Page {page + 1} of {Math.max(pages, 1)}
      </span>
      <button className={action} disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </nav>
  );
}

export function Failure({ error, retry }: { error: string; retry: () => void }) {
  return (
    <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
      {error}{" "}
      <button className="underline" onClick={retry}>
        Try again
      </button>
    </p>
  );
}

export function Confirm({
  title,
  description,
  confirm,
  close,
}: {
  title: string;
  description: string;
  confirm: () => Promise<void>;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    setBusy(true);
    setError("");
    try {
      await confirm();
      close();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent>
        <DialogTitle>{title}?</DialogTitle>
        <DialogDescription className="mt-2 break-words">{description}</DialogDescription>
        {error && (
          <p className="mt-3 text-sm text-rose-300" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button variant="gradient" disabled={busy} onClick={submit}>
            {busy ? "Saving…" : title}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
