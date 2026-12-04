import { useCallback, useEffect, useRef, useState } from "react";
import {
  FolderOpen,
  Loader2,
  Lock,
  LogOut,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  createCard,
  deleteCard,
  fetchCards,
  fetchTags,
  logout,
  updateCard,
} from "../api/client";
import { CardItem } from "../components/CardItem";
import { CardModal } from "../components/CardModal";
import { TagFilterBar } from "../components/TagFilterBar";
import { Toast, type ToastMessage, type ToastTone } from "../components/Toast";
import type { CardFormPayload, CardRecord, TagItem } from "../types/card";

interface GalleryPageProps {
  onLoggedOut: () => void;
}

export function GalleryPage({ onLoggedOut }: GalleryPageProps) {
  const [cards, setCards] = useState<CardRecord[]>([]);
  const [tags, setTags] = useState<TagItem[]>([]);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeTag, setActiveTag] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CardRecord | null>(null);
  const [deletingCard, setDeletingCard] = useState<CardRecord | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((text: string, tone: ToastTone = "success") => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Debounce keyword search to keep 2G host CPU calm while typing.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Desktop quick shortcut "/" to focus search bar.
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (modalOpen || deletingCard) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (event.key === "/" && !isEditable) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [modalOpen, deletingCard]);

  const loadTags = useCallback(async () => {
    try {
      const res = await fetchTags();
      setTags(res.tags);
    } catch {
      // Tag load failure will be surfaced via main cards request if auth expired.
    }
  }, []);

  const loadCards = useCallback(async (q: string, tag: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchCards(q, tag);
      setCards(res.items);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "加载卡片失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  useEffect(() => {
    void loadCards(debouncedQuery, activeTag);
  }, [debouncedQuery, activeTag, loadCards]);

  const handleSaveCard = async (payload: CardFormPayload, cardId: number | null) => {
    if (cardId === null) {
      await createCard(payload);
      showToast("卡片已创建", "success");
    } else {
      await updateCard(cardId, payload);
      showToast("卡片已更新", "success");
    }
    await Promise.all([loadCards(debouncedQuery, activeTag), loadTags()]);
  };

  const handleConfirmDelete = async () => {
    if (!deletingCard) {
      return;
    }
    setConfirmDeleting(true);
    try {
      await deleteCard(deletingCard.id);
      const deletedTitle = deletingCard.title;
      setDeletingCard(null);
      showToast(`已删除「${deletedTitle}」`, "success");
      await Promise.all([loadCards(debouncedQuery, activeTag), loadTags()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除失败", "error");
    } finally {
      setConfirmDeleting(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } catch {
      // Always lock UI locally even if session already expired on server.
    } finally {
      setLoggingOut(false);
      onLoggedOut();
    }
  };

  const hasFilters = Boolean(searchInput.trim() || activeTag);

  return (
    <div className="min-h-dvh bg-slate-50 pb-10">
      {/* Sticky Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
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
                  {loading ? "加载中..." : `共 ${cards.length} 张卡片`}
                </p>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2 sm:order-3">
              <button
                type="button"
                onClick={() => {
                  setEditingCard(null);
                  setModalOpen(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 active:scale-[0.98] sm:px-4 sm:text-sm"
              >
                <Plus className="h-4 w-4" />
                <span>新建卡片</span>
              </button>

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
                <span className="hidden sm:inline">退出锁定</span>
              </button>
            </div>

            {/* Search input: full-width second row on mobile, centered on desktop */}
            <div className="relative w-full sm:order-2 sm:max-w-md sm:flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜索网站名、账号、备注或网址…"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/80 pr-9 pl-10 text-base text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:h-9 sm:text-sm"
              />
              {searchInput ? (
                <button
                  type="button"
                  onClick={() => setSearchInput("")}
                  aria-label="清空搜索"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 sm:pt-6">
        {/* Tag Filter Bar */}
        <div className="mb-4 sm:mb-5">
          <TagFilterBar
            tags={tags}
            activeTag={activeTag}
            totalCards={cards.length}
            onSelectTag={setActiveTag}
          />
        </div>

        {/* Error banner */}
        {loadError ? (
          <div className="mb-4 flex items-center justify-between rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadCards(debouncedQuery, activeTag)}
              className="rounded-lg bg-white px-3 py-1 text-xs font-medium text-rose-700 shadow-xs hover:bg-rose-100"
            >
              重试
            </button>
          </div>
        ) : null}

        {/* Cards Grid / Empty / Loading */}
        {loading && cards.length === 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:gap-5">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white"
              >
                <div className="aspect-[16/10] animate-pulse bg-slate-200/70" />
                <div className="space-y-3 p-4">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200/70" />
                  <div className="h-14 animate-pulse rounded-xl bg-slate-100" />
                </div>
              </div>
            ))}
          </div>
        ) : cards.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300/90 bg-white px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <FolderOpen className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-slate-900">
              {hasFilters ? "没有找到匹配的卡片" : "还没有收藏任何网站卡片"}
            </h2>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-500">
              {hasFilters
                ? "试试更换搜索关键词，或清空当前的标签筛选条件。"
                : "点击下方按钮添加你的第一个常用网站或加密账密，支持直接 Ctrl+V 粘贴截图作为封面。"}
            </p>
            {hasFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setActiveTag("");
                }}
                className="mt-5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                清空搜索与筛选
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditingCard(null);
                  setModalOpen(true);
                }}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
              >
                <Plus className="h-4 w-4" />
                新建第一张卡片
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:gap-5">
            {cards.map((card) => (
              <CardItem
                key={card.id}
                card={card}
                activeTag={activeTag}
                onSelectTag={setActiveTag}
                onEdit={(target) => {
                  setEditingCard(target);
                  setModalOpen(true);
                }}
                onDelete={(target) => setDeletingCard(target)}
                onToast={showToast}
              />
            ))}
          </div>
        )}
      </main>

      {/* Create / Edit Modal */}
      <CardModal
        open={modalOpen}
        editingCard={editingCard}
        existingTags={tags}
        onClose={() => {
          setModalOpen(false);
          setEditingCard(null);
        }}
        onSave={handleSaveCard}
      />

      {/* Delete Confirmation Dialog */}
      {deletingCard ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
          role="alertdialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !confirmDeleting) {
              setDeletingCard(null);
            }
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900">确认删除这张卡片？</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  即将永久删除「<span className="font-medium text-slate-700">{deletingCard.title}</span>」及其关联封面图，删除后无法恢复。
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={confirmDeleting}
                onClick={() => setDeletingCard(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={confirmDeleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
              >
                {confirmDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                确认删除
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <Toast toast={toast} />
    </div>
  );
}
