import { useCallback, useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  CalendarClock,
  Loader2,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import {
  completePlan,
  createPlan,
  deletePlan,
  fetchPlans,
  fetchPlanTags,
  sendTestNotify,
  snoozePlan,
  updatePlan,
} from "../api/client";
import { PlanCard } from "../components/PlanCard";
import { PlanModal } from "../components/PlanModal";
import type { ToastTone } from "../components/Toast";
import type {
  PlanFormPayload,
  PlanRecord,
  PlanStatusFilter,
  PlanSummaryResponse,
  PlanTagItem,
} from "../types/plan";

interface PlansViewProps {
  summary: PlanSummaryResponse | null;
  initialStatusFilter?: PlanStatusFilter;
  onSummaryChange: () => Promise<void>;
  onToast: (text: string, tone?: ToastTone) => void;
}

export function PlansView({
  summary,
  initialStatusFilter = "active",
  onSummaryChange,
  onToast,
}: PlansViewProps) {
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [tags, setTags] = useState<PlanTagItem[]>([]);

  const [statusFilter, setStatusFilter] = useState<PlanStatusFilter>(initialStatusFilter);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeTag, setActiveTag] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [testingNotify, setTestingNotify] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanRecord | null>(null);
  const [deletingPlan, setDeletingPlan] = useState<PlanRecord | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadTags = useCallback(async () => {
    try {
      const res = await fetchPlanTags();
      setTags(res.tags);
    } catch {
      // handled by main list fetch
    }
  }, []);

  const loadPlans = useCallback(async (st: PlanStatusFilter, q: string, tag: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchPlans(st, q, tag);
      setPlans(res.items);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "加载计划列表失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  useEffect(() => {
    void loadPlans(statusFilter, debouncedQuery, activeTag);
  }, [statusFilter, debouncedQuery, activeTag, loadPlans]);

  const refreshAll = async () => {
    await Promise.all([
      loadPlans(statusFilter, debouncedQuery, activeTag),
      loadTags(),
      onSummaryChange(),
    ]);
  };

  const handleSavePlan = async (payload: PlanFormPayload, id: number | null) => {
    if (id === null) {
      await createPlan(payload);
      onToast("计划提醒已创建", "success");
    } else {
      await updatePlan(id, payload);
      onToast("计划已更新", "success");
    }
    await refreshAll();
  };

  const handleComplete = async (plan: PlanRecord, stopRepeat = false) => {
    try {
      const res = await completePlan(plan.id, stopRepeat);
      if (res.cycled) {
        onToast(`已完成本次，下次提醒已自动顺延 ${plan.repeat_days} 天`, "success");
      } else if (res.plan.status === "done") {
        onToast(`已完成「${plan.title}」`, "success");
      } else {
        onToast(`已重新激活「${plan.title}」`, "info");
      }
      await refreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "操作失败", "error");
    }
  };

  const handleSnooze = async (plan: PlanRecord, days: number) => {
    try {
      await snoozePlan(plan.id, days);
      onToast(`已将「${plan.title}」顺延 ${days} 天`, "success");
      await refreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "顺延失败", "error");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingPlan) return;
    setConfirmDeleting(true);
    try {
      await deletePlan(deletingPlan.id);
      const name = deletingPlan.title;
      setDeletingPlan(null);
      onToast(`已删除计划「${name}」`, "success");
      await refreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除失败", "error");
    } finally {
      setConfirmDeleting(false);
    }
  };

  const handleTestNotify = async () => {
    setTestingNotify(true);
    try {
      const res = await sendTestNotify();
      onToast(res.message, "success");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "测试推送失败", "error");
    } finally {
      setTestingNotify(false);
    }
  };

  const dueCount = summary?.due_badge_count ?? 0;

  return (
    <section className="space-y-4 sm:space-y-5">
      {/* Top 4 Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => setStatusFilter("due")}
          className={`rounded-2xl border p-3.5 text-left transition ${
            statusFilter === "due"
              ? "border-rose-300 bg-rose-50/70 ring-1 ring-rose-200"
              : "border-slate-200/90 bg-white hover:border-rose-200"
          }`}
        >
          <p className="text-[11px] font-medium text-slate-500">已到期 / 今日提醒</p>
          <p className={`mt-1 text-2xl font-bold ${dueCount > 0 ? "text-rose-600" : "text-slate-900"}`}>
            {dueCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter("active")}
          className={`rounded-2xl border p-3.5 text-left transition ${
            statusFilter === "active"
              ? "border-indigo-300 bg-indigo-50/60 ring-1 ring-indigo-200"
              : "border-slate-200/90 bg-white hover:border-indigo-200"
          }`}
        >
          <p className="text-[11px] font-medium text-slate-500">进行中目标</p>
          <p className="mt-1 text-2xl font-bold text-indigo-600">
            {summary?.active_count ?? 0}
          </p>
        </button>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5">
          <p className="text-[11px] font-medium text-slate-500">7 天内临近</p>
          <p className="mt-1 text-2xl font-bold text-sky-600">{summary?.soon_count ?? 0}</p>
        </div>

        <button
          type="button"
          onClick={() => setStatusFilter("done")}
          className={`rounded-2xl border p-3.5 text-left transition ${
            statusFilter === "done"
              ? "border-emerald-300 bg-emerald-50/60 ring-1 ring-emerald-200"
              : "border-slate-200/90 bg-white hover:border-emerald-200"
          }`}
        >
          <p className="text-[11px] font-medium text-slate-500">已完成归档</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">
            {summary?.done_count ?? 0}
          </p>
        </button>
      </div>

      {/* WeChat Notification Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-3">
        <div className="flex items-center gap-2 text-xs">
          {summary?.notify_configured ? (
            <>
              <Bell className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className="font-medium text-slate-700">
                微信主动推送已启用：
                <span className="text-emerald-700">{summary.notify_provider_label}</span>
              </span>
            </>
          ) : (
            <>
              <BellOff className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="text-slate-500">
                当前仅启用站内红点提醒（在服务器 <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">.env</code> 配 PushPlus / Server酱 / 企业微信即可同步推手机微信）
              </span>
            </>
          )}
        </div>

        {summary?.notify_configured ? (
          <button
            type="button"
            disabled={testingNotify}
            onClick={() => void handleTestNotify()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-60"
          >
            {testingNotify ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            发送微信测试提醒
          </button>
        ) : null}
      </div>

      {/* Toolbar: Search + Status Tabs + New Plan Button */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:flex-1">
          <div className="inline-flex w-fit rounded-xl border border-slate-200 bg-white p-1 text-xs">
            {(
              [
                { value: "active", label: "进行中" },
                { value: "due", label: `今日及逾期${dueCount > 0 ? ` (${dueCount})` : ""}` },
                { value: "done", label: "已完成" },
                { value: "all", label: "全部" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={`rounded-lg px-3 py-1.5 font-medium transition ${
                  statusFilter === opt.value
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索计划或备注…"
              className="h-9 w-full rounded-xl border border-slate-200 bg-white pr-8 pl-9 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                aria-label="清空搜索"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingPlan(null);
            setModalOpen(true);
          }}
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 active:scale-[0.98] sm:text-sm"
        >
          <Plus className="h-4 w-4" />
          <span>新建计划</span>
        </button>
      </div>

      {/* Tag Pills */}
      {tags.length > 0 || activeTag ? (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar sm:flex-wrap sm:overflow-visible">
          <span className="shrink-0 text-[11px] text-slate-400">标签：</span>
          <button
            type="button"
            onClick={() => setActiveTag("")}
            className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
              activeTag === "" ? "bg-slate-800 text-white" : "bg-slate-200/70 text-slate-600"
            }`}
          >
            全部
          </button>
          {tags.map((t) => {
            const selected = activeTag === t.name;
            return (
              <button
                key={t.name}
                type="button"
                onClick={() => setActiveTag(selected ? "" : t.name)}
                className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                  selected
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-200/70 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                }`}
              >
                #{t.name} ({t.count})
              </button>
            );
          })}
        </div>
      ) : null}

      {loadError ? (
        <div className="flex items-center justify-between rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadPlans(statusFilter, debouncedQuery, activeTag)}
            className="rounded-lg bg-white px-3 py-1 text-xs font-medium text-rose-700 shadow-xs"
          >
            重试
          </button>
        </div>
      ) : null}

      {/* Plan List */}
      {loading && plans.length === 0 ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-2xl border border-slate-200/80 bg-white" />
          ))}
        </div>
      ) : plans.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300/90 bg-white px-6 py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-500">
            <CalendarClock className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900">
            {statusFilter === "due"
              ? "太棒了，今天没有待处理的到期提醒"
              : statusFilter === "done"
                ? "还没有已完成的计划"
                : "还没有设定任何计划目标"}
          </h2>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-500">
            新建一个目标并一键设定「3 天后 / 7 天后 / 任意 N 天后提醒」，支持任意天数循环提醒与一键顺延。
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingPlan(null);
              setModalOpen(true);
            }}
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            新建计划提醒
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {plans.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              activeTag={activeTag}
              onSelectTag={setActiveTag}
              onComplete={handleComplete}
              onSnooze={handleSnooze}
              onEdit={(target) => {
                setEditingPlan(target);
                setModalOpen(true);
              }}
              onDelete={(target) => setDeletingPlan(target)}
            />
          ))}
        </div>
      )}

      <PlanModal
        open={modalOpen}
        editingPlan={editingPlan}
        existingTags={tags}
        onClose={() => {
          setModalOpen(false);
          setEditingPlan(null);
        }}
        onSave={handleSavePlan}
      />

      {deletingPlan ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
          role="alertdialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !confirmDeleting) setDeletingPlan(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900">确认删除这条计划？</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  即将永久删除「<span className="font-medium text-slate-700">{deletingPlan.title}</span>」，删除后无法恢复。
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={confirmDeleting}
                onClick={() => setDeletingPlan(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={confirmDeleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {confirmDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                确认删除
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
