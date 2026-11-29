"use client";

import { useEffect, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { Alert, type AlertVariant } from "@/components/ui/alert";
import { cn, focusRing } from "@/lib/cn";

/**
 * Tiny toast: `showToast(...)` from any client component, rendered by the one
 * <Toaster /> in the app shell. The shell stays mounted during client-side
 * navigation, so a toast shown just before `router.push` is still visible on
 * the next page. Uses <Alert>, so errors are announced (role="alert") and the
 * rest politely (role="status").
 */
type Toast = { id: number; variant: AlertVariant; message: string };

const DURATION_MS = 8_000;
let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function showToast(variant: AlertVariant, message: string): void {
  toasts = [...toasts, { id: nextId++, variant, message }];
  emit();
}

function dismiss(id: number): void {
  toasts = toasts.filter((toast) => toast.id !== id);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const EMPTY: Toast[] = [];

export function Toaster() {
  const items = useSyncExternalStore(subscribe, () => toasts, () => EMPTY);
  return (
    // a labelled landmark, so toasts are never content outside a region
    <section
      aria-label="Notifications"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {items.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </section>
  );
}

function ToastItem({ toast }: { toast: Toast }) {
  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast.id]);

  return (
    <div className="pointer-events-auto relative shadow-md">
      <Alert variant={toast.variant} className="pr-10">
        {toast.message}
      </Alert>
      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        aria-label="Dismiss notification"
        className={cn("absolute right-2 top-2 rounded p-1 text-zinc-600 hover:bg-black/5", focusRing)}
      >
        <X aria-hidden className="size-4" />
      </button>
    </div>
  );
}
