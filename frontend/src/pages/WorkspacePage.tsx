import { useCallback, useEffect, useRef, useState } from "react";
import {
  BellRing,
  CalendarClock,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  X,
} from "lucide-react";
import { fetchPlansSummary, logout } from "../api/client";
import { Toast, type ToastMessage, type ToastTone } from "../components/Toast";
import type { PlanStatusFilter, PlanSummaryResponse } from "../types/plan";
import { CredentialsView } from "./CredentialsView";
import { GalleryPage } from "./GalleryPage";
import { PlansView } from "./PlansView";

type WorkspaceTab = "cards" | "credentials" | "plans";

interface WorkspacePageProps {
  onLoggedOut: () => void;
}

const TAB_STORAGE_KEY = "card_vault_active_tab";

function loadInitialTab(): WorkspaceTab {
  try {
    const saved = sessionStorage.getItem(TAB_STORAGE_KEY);
    if (saved === "cards" || saved === "credentials" || saved === "plans") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "cards";
}

export function WorkspacePage({ onLoggedOut }: WorkspacePageProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(loadInitialTab);
  const [planFilterOverride, setPlanFilterOverride] = useState<PlanStatusFilter>("active");
  const [planSummary, setPlanSummary] = useState<PlanSummaryResponse | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, tone: ToastTone = "success") => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const refreshPlanSummary = useCallback(async () => {
    try {
      const res = await fetchPlansSummary();
      setPlanSummary(res);
    } catch {
      // Auth expiration handled globally by client.ts
    }
  }, []);

  useEffect(() => {
    void refreshPlanSummary();
    // Refresh summary gently every 60s so in-app due badges stay current.
    const interval = window.setInterval(() => {
      void refreshPlanSummary();
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [refreshPlanSummary]);

  const switchTab = (tab: WorkspaceTab, filter?: PlanStatusFilter) => {
    setActiveTab(tab);
    if (filter) {
      setPlanFilterOverride(filter);
    }
    try {
      sessionStorage.setItem(TAB_STORAGE_KEY, tab);
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } catch {
      // Always lock UI locally
    } finally {
      setLoggingOut(false);
      onLoggedOut();
    }
  };

  const dueBadgeCount = planSummary?.due_badge_count ?? 0;

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    mobileLabel: string;
    icon: typeof Globe;
    badge?: number;
  }> = [
    { id: "cards", label: "网站收藏", mobileLabel: "网站", icon: Globe },
    { id: "credentials", label: "账密管理", mobileLabel: "账密", icon: KeyRound },
    {
      id: "plans",
      label: "计划体系",
      mobileLabel: "计划",
      icon: CalendarClock,
      badge: dueBadgeCount,
    },
  ];

  return (
    <div className="min-h-dvh bg-slate-50 pb-24 sm:pb-12">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 text-white shadow-xs">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight tracking-tight text-slate-900">
                站卡密盒
              </h1>
              <p className="text-[11px] text-slate-400">
                {activeTab === "cards"
                  ? "网站视觉画廊"
                  : activeTab === "credentials"
                    ? "独立加密账密库"
                    : "目标与提醒体系"}
              </p>
            </div>
          </div>

          {/* Desktop 3-Tab Navigation */}
          <nav
            aria-label="主栏目导航"
            className="hidden items-center gap-1 rounded-xl border border-slate-200/90 bg-slate-100/80 p-1 sm:flex"
          >
            {navItems.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => switchTab(tab.id)}
                  className={`relative inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-medium transition ${
                    isActive
                      ? "bg-white text-indigo-700 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{tab.label}</span>
                  {tab.badge && tab.badge > 0 ? (
                    <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                      {tab.badge > 99 ? "99+" : tab.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {/* Logout Button */}
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            title="锁定并退出登录"
            aria-label="退出登录"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] disabled:opacity-60"
          >
            {loggingOut ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4" />
            )}
            <span>退出锁定</span>
          </button>
        </div>
      </header>

      {/* In-App Layer-1 Due Plan Reminder Banner (shown on other tabs when plans are due) */}
      {dueBadgeCount > 0 && activeTab !== "plans" && !bannerDismissed ? (
        <div className="border-b border-amber-200/90 bg-amber-50/90">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 text-xs text-amber-900 sm:px-6">
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                你有 <strong className="font-semibold text-rose-600">{dueBadgeCount}</strong> 条计划已到期或今日待提醒
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => switchTab("plans", "due")}
                className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-amber-700"
              >
                去处理
              </button>
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                aria-label="关闭提醒条"
                className="rounded-md p-1 text-amber-600 hover:bg-amber-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content Area */}
      <main className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 sm:pt-6">
        {activeTab === "cards" ? <GalleryPage onToast={showToast} /> : null}
        {activeTab === "credentials" ? <CredentialsView onToast={showToast} /> : null}
        {activeTab === "plans" ? (
          <PlansView
            summary={planSummary}
            initialStatusFilter={planFilterOverride}
            onSummaryChange={refreshPlanSummary}
            onToast={showToast}
          />
        ) : null}
      </main>

      {/* Mobile Fixed Bottom 3-Tab Bar */}
      <nav
        aria-label="移动端底部导航"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 backdrop-blur-md sm:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="grid grid-cols-3">
          {navItems.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-medium transition ${
                  isActive ? "text-indigo-600" : "text-slate-500"
                }`}
              >
                <span className="relative">
                  <Icon className="h-5 w-5" />
                  {tab.badge && tab.badge > 0 ? (
                    <span className="absolute -top-1.5 -right-2.5 inline-flex min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 py-0.5 text-[9px] font-bold leading-none text-white">
                      {tab.badge > 99 ? "99+" : tab.badge}
                    </span>
                  ) : null}
                </span>
                <span>{tab.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <Toast toast={toast} />
    </div>
  );
}
