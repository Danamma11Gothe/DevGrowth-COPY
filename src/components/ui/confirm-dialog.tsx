"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Alert } from "@/components/ui/alert";
import { Button, type ButtonProps } from "@/components/ui/button";

/** "danger": red confirm button, focus starts on Cancel. "default": primary confirm button. */
export type ConfirmTone = "danger" | "default";

export type ConfirmDialogText = {
  title: string;
  /** ONE short sentence. */
  description: string;
  confirmLabel: string;
  tone?: ConfirmTone;
};

export type ConfirmDialogProps = ConfirmDialogText & {
  open: boolean;
  /** While true, both buttons are disabled and Esc / backdrop clicks are ignored. */
  pending?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Accessible "Are you sure?" dialog built on the native <dialog> element.
 * showModal() makes the rest of the page inert, so focus stays inside the
 * dialog. Esc and a click on the dimmed backdrop cancel. When it closes,
 * focus goes back to the button that opened it.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  tone = "default",
  pending = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const pointerDownOnBackdrop = useRef(false);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      // Destructive: start on Cancel, so Enter does not delete by accident.
      (tone === "danger" ? cancelRef : confirmRef).current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, tone]);

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-lg border border-zinc-300 bg-white p-0 text-zinc-900 shadow-lg backdrop:bg-zinc-900/50"
      onCancel={(event) => {
        // Esc: we decide (the dialog stays open while the action runs).
        event.preventDefault();
        if (!pending) onCancel();
      }}
      onClose={() => {
        const opener = openerRef.current;
        openerRef.current = null;
        if (opener?.isConnected) opener.focus();
        if (open) onCancel(); // closed by the browser itself: keep the state in sync
      }}
      onPointerDown={(event) => {
        pointerDownOnBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // The content fills the dialog box, so a click on the dialog itself is a click on the backdrop.
        if (pointerDownOnBackdrop.current && event.target === event.currentTarget && !pending) onCancel();
      }}
    >
      <div className="p-6">
        <h2 id={titleId} className="text-base font-semibold text-zinc-900">
          {title}
        </h2>
        <p id={descriptionId} className="mt-2 text-sm text-zinc-600">
          {description}
        </p>
        {error ? (
          <div className="mt-4">
            <Alert variant="error">{error}</Alert>
          </div>
        ) : null}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button ref={cancelRef} variant="secondary" disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            ref={confirmRef}
            variant={tone === "danger" ? "danger" : "primary"}
            loading={pending}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

export type ConfirmButtonProps = Omit<ButtonProps, "onClick" | "type" | "loading"> & {
  dialog: ConfirmDialogText;
  /**
   * Runs after the user confirms (client handler). Return an error message to
   * keep the dialog open and show it; return nothing to close it.
   * Leave it out to submit the surrounding <form> instead (form Server Action).
   */
  onConfirm?: () => Promise<string | null | void> | string | null | void;
  children: ReactNode;
};

/**
 * A button that asks first. Works two ways:
 * - with `onConfirm`: runs the handler, shows a pending state, keeps the dialog open on error
 * - inside a <form action={serverAction}> without `onConfirm`: submits the form on confirm
 */
export function ConfirmButton({ dialog, onConfirm, disabled, children, ...buttonProps }: ConfirmButtonProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, startTransition] = useTransition();
  // Pending state of the surrounding <form> (false when there is none).
  const { pending: formPending } = useFormStatus();
  const sawFormPending = useRef(false);
  const pending = running || formPending;

  // Form mode: close once the form's action has finished (if the page did not navigate away).
  useEffect(() => {
    if (formPending) sawFormPending.current = true;
    else if (sawFormPending.current) {
      sawFormPending.current = false;
      setOpen(false);
    }
  }, [formPending]);

  function handleConfirm() {
    setError(null);
    if (!onConfirm) {
      triggerRef.current?.form?.requestSubmit();
      return;
    }
    startTransition(async () => {
      try {
        const message = await onConfirm();
        if (message) setError(message);
        else setOpen(false);
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });
  }

  return (
    <>
      <Button
        ref={triggerRef}
        {...buttonProps}
        disabled={disabled || pending}
        aria-haspopup="dialog"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        {children}
      </Button>
      <ConfirmDialog
        {...dialog}
        open={open}
        pending={pending}
        error={error}
        onConfirm={handleConfirm}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}
