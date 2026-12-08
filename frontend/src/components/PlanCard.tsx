import { useState } from "react";
import {
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock3,
  Loader2,
  Pencil,
  Repeat,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { PlanRecord } from "../types/plan";

interface PlanCardProps {
  plan: PlanRecord;
  activeTag: string;
  onSelectTag: (tag: string) => void;
  onComplete: (plan: PlanRecord, stopRepeat?: boolean) => Promise<void>;
  onSnooze: (plan: PlanRecord, days: number) => Promise<void>;
  onEdit: (plan: PlanRecord) => void;
  onDelete: (plan: PlanRecord) => void;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatDateTime(dt: Date): string {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

function formatShortTime(dt: Date): string {
  return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

function formatMonthDayTime(dt: Date): string {
  return `${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

function getCountdownBadge(plan: PlanRecord): {
  label: string;
  toneClass: string;
  isUrgent: boolean;
} {
  const dt = new Date(plan.remind_at);
  if (Number.isNaN(dt.getTime())) {
    return {
      label: plan.remind_at,
      toneClass: "bg-slate-100 text-slate-600",
      isUrgent: false,
    };
  }

  if (plan.status === "done") {
    return {
      label: `原定 ${formatMonthDayTime(dt)}`,
      toneClass: "bg-emerald-50 text-emerald-700 border border-emerald-200/80",
      isUrgent: false,
    };
  }

  const now = new Date();
  const diffMs = dt.getTime() - now.getTime();
  if (diffMs <= 0) {
    const overdueMins = Math.floor(Math.abs(diffMs) / 60000);
    const overdueHours = Math.floor(overdueMins / 60);
    const overdueDays = Math.floor(overdueHours / 24);
    const overdueText =
      overdueDays >= 1
        ? `已逾期 ${overdueDays} 天`
        : overdueHours >= 1
          ? `已逾期 ${overdueHours} 小时`
          : "已到期提醒";
    return {
      label: `${overdueText} · ${formatMonthDayTime(dt)}`,
      toneClass: "bg-rose-50 text-rose-700 border border-rose-200",
      isUrgent: true,
    };
  }

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const dayDiff = Math.round((targetStart - todayStart) / 86400000);

  if (dayDiff === 0) {
    return {
      label: `今天 ${formatShortTime(dt)} 提醒`,
      toneClass: "bg-amber-50 text-amber-700 border border-amber-200",
      isUrgent: true,
    };
  }
  if (dayDiff === 1) {
    return {
      label: `明天 ${formatShortTime(dt)}`,
      toneClass: "bg-indigo-50 text-indigo-700 border border-indigo-200/80",
      isUrgent: false,
    };
  }
  if (dayDiff <= 7) {
    return {
      label: `${dayDiff} 天后 · ${formatMonthDayTime(dt)}`,
      toneClass: "bg-sky-50 text-sky-700 border border-sky-200/80",
      isUrgent: false,
    };
  }
  return {
    label: `${dayDiff} 天后 · ${formatDateTime(dt)}`,
    toneClass: "bg-slate-100 text-slate-600 border border-slate-200/80",
    isUrgent: false,
  };
}

function getPriorityStyle(priority: PlanRecord["priority"]): { label: string; cls: string } {
  switch (priority) {
    case "high":
      return { label: "高优先", cls: "bg-rose-100/80 text-rose-700" };
    case "low":
      return { label: "低优先", cls: "bg-slate-100 text-slate-500" };
    default:
      return { label: "中优先", cls: "bg-amber-100/80 text-amber-700" };
  }
}

export function PlanCard({
  plan,
  activeTag,
  onSelectTag,
  onComplete,
  onSnooze,
  onEdit,
  onDelete,
}: PlanCardProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const countdown = getCountdownBadge(plan);
  const priority = getPriorityStyle(plan.priority);
  const isDone = plan.status === "done";
  const isRepeating = plan.repeat_days > 0;

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <article
      className={`rounded-2xl border bg-white p-4 shadow-xs transition duration-150 ${
        countdown.isUrgent && !isDone
          ? "border-rose-200/90 ring-1 ring-rose-100/80"
          : "border-slate-200/90 hover:border-slate-300"
      } ${isDone ? "opacity-80" : ""}`}
    >
      <div className="flex items-start gap-3">
        {/* Complete / Cycle Toggle Button */}
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void runAction("complete", () => onComplete(plan, false))}
          title={
            isDone
              ? "重新打开计划"
              : isRepeating
                ? `完成本次并自动进入下一个 ${plan.repeat_days} 天循环`
                : "标记为已完成"
          }
          aria-label={isDone ? "重新打开计划" : "完成计划"}
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition active:scale-95 disabled:opacity-60 ${
            isDone
              ? "border-emerald-500 bg-emerald-500 text-white hover:bg-emerald-600"
              : isRepeating
                ? "border-indigo-400 bg-indigo-50 text-indigo-600 hover:border-indigo-600 hover:bg-indigo-600 hover:text-white"
                : "border-slate-300 bg-white text-transparent hover:border-emerald-500 hover:text-emerald-500"
          }`}
        >
          {busyAction === "complete" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
          ) : isDone ? (
            <Check className="h-3.5 w-3.5" />
          ) : isRepeating ? (
            <Repeat className="h-3 w-3" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
        </button>

        {/* Main Content */}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3
              className={`text-sm font-semibold leading-snug sm:text-base ${
                isDone ? "text-slate-500 line-through" : "text-slate-900"
              }`}
            >
              {plan.title}
            </h3>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onEdit(plan)}
                aria-label={`编辑 ${plan.title}`}
                title="编辑计划"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDelete(plan)}
                aria-label={`删除 ${plan.title}`}
                title="删除计划"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Badges Row */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium ${countdown.toneClass}`}
            >
              <CalendarClock className="h-3 w-3 shrink-0" />
              {countdown.label}
            </span>

            <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${priority.cls}`}>
              {priority.label}
            </span>

            {isRepeating ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">
                <Repeat className="h-3 w-3" />
                每 {plan.repeat_days} 天循环
              </span>
            ) : null}

            {plan.notified_at && !isDone ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                <BellRing className="h-3 w-3" />
                已推微信
              </span>
            ) : null}
          </div>

          {/* Description */}
          {plan.description ? (
            <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-500">
              {plan.description}
            </p>
          ) : null}

          {/* Tags */}
          {plan.tags.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {plan.tags.map((tag) => {
                const selected = activeTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onSelectTag(selected ? "" : tag)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      selected
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                    }`}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Action Bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
            {!isDone ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                    <Clock3 className="h-3 w-3" />
                    顺延：
                  </span>
                  {[1, 3, 7].map((days) => (
                    <button
                      key={days}
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void runAction(`snooze-${days}`, () => onSnooze(plan, days))}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-60"
                    >
                      {busyAction === `snooze-${days}` ? "..." : `+${days}天`}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  {isRepeating ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void runAction("stop", () => onComplete(plan, true))}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-500 transition hover:border-slate-300 hover:text-slate-700 disabled:opacity-60"
                    >
                      结束循环
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void runAction("complete", () => onComplete(plan, false))}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    {isRepeating ? "完成本次" : "标记完成"}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex w-full items-center justify-between text-[11px] text-slate-400">
                <span>
                  {plan.completed_at
                    ? `完成于 ${formatDateTime(new Date(plan.completed_at))}`
                    : "已完成"}
                </span>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void runAction("complete", () => onComplete(plan, false))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-indigo-200 hover:text-indigo-600"
                >
                  <RotateCcw className="h-3 w-3" />
                  重新激活
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
