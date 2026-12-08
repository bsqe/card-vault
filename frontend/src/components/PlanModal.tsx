import { useEffect, useRef, useState } from "react";
import { CalendarClock, Loader2, Plus, Repeat, X } from "lucide-react";
import type {
  PlanFormPayload,
  PlanPriority,
  PlanRecord,
  PlanTagItem,
} from "../types/plan";

interface PlanModalProps {
  open: boolean;
  editingPlan: PlanRecord | null;
  existingTags: PlanTagItem[];
  onClose: () => void;
  onSave: (payload: PlanFormPayload, id: number | null) => Promise<void>;
}

const QUICK_REMIND_DAYS = [
  { label: "今天", days: 0 },
  { label: "+1天", days: 1 },
  { label: "+3天", days: 3 },
  { label: "+7天", days: 7 },
  { label: "+15天", days: 15 },
  { label: "+30天", days: 30 },
];

const QUICK_REPEAT_DAYS = [
  { label: "每天", days: 1 },
  { label: "每3天", days: 3 },
  { label: "每周", days: 7 },
  { label: "每15天", days: 15 },
  { label: "每月(30天)", days: 30 },
  { label: "每季(90天)", days: 90 },
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toLocalDateTimeInputValue(dt: Date): string {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}T${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

function computeFutureLocalDateTime(daysAhead: number, keepTimeFrom?: string): string {
  const now = new Date();
  if (daysAhead === 0) {
    const target = new Date(now.getTime() + 60 * 60 * 1000);
    target.setSeconds(0, 0);
    return toLocalDateTimeInputValue(target);
  }

  let hour = 9;
  let minute = 0;
  if (keepTimeFrom && keepTimeFrom.includes("T")) {
    const parts = keepTimeFrom.split("T")[1]?.split(":");
    const parsedH = Number(parts?.[0]);
    const parsedM = Number(parts?.[1]);
    if (!Number.isNaN(parsedH) && !Number.isNaN(parsedM)) {
      hour = parsedH;
      minute = parsedM;
    }
  }
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead, hour, minute, 0, 0);
  return toLocalDateTimeInputValue(target);
}

function splitTagsInput(raw: string): string[] {
  return raw
    .split(/[,，;；]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function PlanModal({
  open,
  editingPlan,
  existingTags,
  onClose,
  onSave,
}: PlanModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<PlanPriority>("medium");
  const [remindLocal, setRemindLocal] = useState("");
  const [customDaysInput, setCustomDaysInput] = useState("3");

  const [repeatEnabled, setRepeatEnabled] = useState(false);
  const [repeatDaysInput, setRepeatDaysInput] = useState("7");

  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const titleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(editingPlan?.title ?? "");
    setDescription(editingPlan?.description ?? "");
    setPriority(editingPlan?.priority ?? "medium");

    if (editingPlan?.remind_at) {
      const parsed = new Date(editingPlan.remind_at);
      setRemindLocal(
        Number.isNaN(parsed.getTime())
          ? computeFutureLocalDateTime(3)
          : toLocalDateTimeInputValue(parsed)
      );
      setCustomDaysInput("");
    } else {
      setRemindLocal(computeFutureLocalDateTime(3));
      setCustomDaysInput("3");
    }

    const rDays = editingPlan?.repeat_days ?? 0;
    setRepeatEnabled(rDays > 0);
    setRepeatDaysInput(rDays > 0 ? String(rDays) : "7");

    setTags(editingPlan?.tags ?? []);
    setTagDraft("");
    setError(null);
    setSubmitting(false);

    const timer = window.setTimeout(() => {
      titleInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open, editingPlan]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, submitting, onClose]);

  if (!open) {
    return null;
  }

  const applyDaysOffset = (days: number) => {
    const safeDays = Math.max(0, Math.min(3650, days));
    setCustomDaysInput(String(safeDays));
    setRemindLocal(computeFutureLocalDateTime(safeDays, remindLocal));
  };

  const addTagsFromText = (raw: string) => {
    const incoming = splitTagsInput(raw);
    if (incoming.length === 0) return;
    setTags((prev) => {
      const next = [...prev];
      for (const item of incoming) {
        if (!next.includes(item) && next.length < 20) {
          next.push(item);
        }
      }
      return next;
    });
    setTagDraft("");
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("请填写目标或计划标题");
      titleInputRef.current?.focus();
      return;
    }

    const parsedDate = new Date(remindLocal);
    if (!remindLocal || Number.isNaN(parsedDate.getTime())) {
      setError("请设置有效的提醒日期和时间");
      return;
    }

    let repeatDays = 0;
    if (repeatEnabled) {
      const parsedRepeat = Number.parseInt(repeatDaysInput, 10);
      if (Number.isNaN(parsedRepeat) || parsedRepeat < 1 || parsedRepeat > 3650) {
        setError("循环提醒天数请输入 1 ~ 3650 之间的整数");
        return;
      }
      repeatDays = parsedRepeat;
    }

    const mergedTags = [...tags];
    for (const extraTag of splitTagsInput(tagDraft)) {
      if (!mergedTags.includes(extraTag) && mergedTags.length < 20) {
        mergedTags.push(extraTag);
      }
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSave(
        {
          title: cleanTitle,
          description: description.trim(),
          tags: mergedTags,
          priority,
          remindAt: parsedDate.toISOString(),
          repeatDays,
        },
        editingPlan?.id ?? null
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存计划失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  const suggestedTags = existingTags.filter((t) => !tags.includes(t.name));

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plan-modal-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-h-[90vh] sm:max-w-lg sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="plan-modal-title" className="text-base font-semibold text-slate-900">
              {editingPlan ? "编辑计划目标" : "新建计划与提醒"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              设置目标与“几天后提醒”，支持任意天数循环与微信到期推送
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭弹窗"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </div>
            ) : null}

            {/* Title */}
            <div>
              <label htmlFor="plan-title" className="mb-1 block text-xs font-medium text-slate-700">
                目标 / 计划内容 <span className="text-rose-500">*</span>
              </label>
              <input
                ref={titleInputRef}
                id="plan-title"
                type="text"
                required
                maxLength={150}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：续费服务器、备份数据库、复习英语第 3 章"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
              />
            </div>

            {/* N-Day Reminder Picker */}
            <div className="space-y-2.5 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-900">
                  <CalendarClock className="h-3.5 w-3.5 text-indigo-600" />
                  几天后提醒
                </span>
                <div className="flex items-center gap-1.5 text-xs text-slate-600">
                  <span>自定义</span>
                  <input
                    type="number"
                    min={0}
                    max={3650}
                    value={customDaysInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomDaysInput(val);
                      const num = Number.parseInt(val, 10);
                      if (!Number.isNaN(num) && num >= 0 && num <= 3650) {
                        setRemindLocal(computeFutureLocalDateTime(num, remindLocal));
                      }
                    }}
                    placeholder="N"
                    className="w-16 rounded-lg border border-indigo-200 bg-white px-2 py-1 text-center text-xs font-semibold text-indigo-700 focus:border-indigo-500 focus:outline-none"
                  />
                  <span>天后</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_REMIND_DAYS.map((opt) => (
                  <button
                    key={opt.days}
                    type="button"
                    onClick={() => applyDaysOffset(opt.days)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      customDaysInput === String(opt.days)
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "border border-indigo-200/80 bg-white text-indigo-700 hover:bg-indigo-100/70"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="plan-remind-at" className="mb-1 block text-[11px] text-slate-500">
                  精确提醒日期与时间（可自由微调小时分钟）：
                </label>
                <input
                  id="plan-remind-at"
                  type="datetime-local"
                  required
                  value={remindLocal}
                  onChange={(e) => {
                    setRemindLocal(e.target.value);
                    setCustomDaysInput("");
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
                />
              </div>
            </div>

            {/* Arbitrary-Day Repeating Reminder */}
            <div className="space-y-2.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Repeat className="h-3.5 w-3.5 text-violet-600" />
                  循环提醒设置
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setRepeatEnabled(false)}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      !repeatEnabled ? "bg-slate-800 text-white" : "text-slate-600"
                    }`}
                  >
                    仅一次
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepeatEnabled(true)}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      repeatEnabled ? "bg-violet-600 text-white" : "text-slate-600"
                    }`}
                  >
                    按天循环
                  </button>
                </div>
              </div>

              {repeatEnabled ? (
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_REPEAT_DAYS.map((opt) => (
                      <button
                        key={opt.days}
                        type="button"
                        onClick={() => setRepeatDaysInput(String(opt.days))}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                          repeatDaysInput === String(opt.days)
                            ? "bg-violet-600 text-white"
                            : "border border-slate-200 bg-white text-slate-600 hover:border-violet-200 hover:text-violet-700"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <span>每</span>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={repeatDaysInput}
                      onChange={(e) => setRepeatDaysInput(e.target.value)}
                      className="w-20 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-center text-sm font-semibold text-violet-700 focus:border-violet-500 focus:outline-none"
                    />
                    <span>天循环提醒一次（点击「完成本次」自动顺延）</span>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Priority */}
            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-700">优先级</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: "high", label: "高优先", active: "border-rose-500 bg-rose-50 text-rose-700" },
                    { value: "medium", label: "中优先", active: "border-amber-500 bg-amber-50 text-amber-700" },
                    { value: "low", label: "低优先", active: "border-slate-500 bg-slate-100 text-slate-700" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setPriority(item.value)}
                    className={`rounded-xl border py-2 text-xs font-semibold transition ${
                      priority === item.value
                        ? item.active
                        : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tags */}
            <div>
              <label htmlFor="plan-tags" className="mb-1 block text-xs font-medium text-slate-700">
                分类标签（选填）
              </label>
              {tags.length > 0 ? (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700"
                    >
                      #{tag}
                      <button
                        type="button"
                        onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                        aria-label={`移除标签 ${tag}`}
                        className="text-indigo-400 hover:text-indigo-700"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="flex gap-2">
                <input
                  id="plan-tags"
                  type="text"
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "," || e.key === "，") {
                      e.preventDefault();
                      addTagsFromText(tagDraft);
                    }
                  }}
                  placeholder="输入标签后回车，如：学习、续费、生活"
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => addTagsFromText(tagDraft)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加
                </button>
              </div>
              {suggestedTags.length > 0 ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-400">已有标签：</span>
                  {suggestedTags.slice(0, 10).map((t) => (
                    <button
                      key={t.name}
                      type="button"
                      onClick={() => addTagsFromText(t.name)}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      + {t.name}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Description */}
            <div>
              <label htmlFor="plan-desc" className="mb-1 block text-xs font-medium text-slate-700">
                具体步骤 / 备注（选填）
              </label>
              <textarea
                id="plan-desc"
                rows={3}
                maxLength={5000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="拆解执行步骤、注意事项或到期提醒时要看的备忘…"
                className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {submitting ? "保存中..." : editingPlan ? "保存修改" : "创建计划"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
