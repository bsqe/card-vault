import { AlertCircle, CheckCircle2, Info } from "lucide-react";

export type ToastTone = "success" | "error" | "info";

export interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}

interface ToastProps {
  toast: ToastMessage | null;
}

export function Toast({ toast }: ToastProps) {
  if (!toast) {
    return null;
  }

  const toneStyle =
    toast.tone === "success"
      ? "bg-slate-900 text-white border-slate-700/80"
      : toast.tone === "error"
        ? "bg-rose-600 text-white border-rose-500"
        : "bg-indigo-600 text-white border-indigo-500";

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-20 z-50 flex justify-center sm:inset-x-auto sm:right-6 sm:bottom-6 sm:justify-end"
    >
      <div
        className={`flex max-w-sm items-center gap-2.5 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-lg shadow-slate-900/15 transition-all ${toneStyle}`}
      >
        {toast.tone === "success" ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
        ) : toast.tone === "error" ? (
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-100" />
        ) : (
          <Info className="h-4 w-4 shrink-0 text-indigo-100" />
        )}
        <span className="leading-snug">{toast.text}</span>
      </div>
    </div>
  );
}
