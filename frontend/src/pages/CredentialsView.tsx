import { useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, Loader2, Plus, Search, ShieldCheck, Trash2, X } from "lucide-react";
import {
  createCredential,
  deleteCredential,
  fetchCredentials,
  fetchCredentialsMeta,
  updateCredential,
} from "../api/client";
import { CredentialItem } from "../components/CredentialItem";
import { CredentialModal } from "../components/CredentialModal";
import type { ToastTone } from "../components/Toast";
import type {
  CountItem,
  CredentialFormPayload,
  CredentialRecord,
} from "../types/credential";

interface CredentialsViewProps {
  onToast: (text: string, tone?: ToastTone) => void;
}

export function CredentialsView({ onToast }: CredentialsViewProps) {
  const [items, setItems] = useState<CredentialRecord[]>([]);
  const [categories, setCategories] = useState<CountItem[]>([]);
  const [tags, setTags] = useState<CountItem[]>([]);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("");
  const [activeTag, setActiveTag] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CredentialRecord | null>(null);
  const [deletingItem, setDeletingItem] = useState<CredentialRecord | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);

  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadMeta = useCallback(async () => {
    try {
      const meta = await fetchCredentialsMeta();
      setCategories(meta.categories);
      setTags(meta.tags);
    } catch {
      // Auth expiry handled via main list fetch.
    }
  }, []);

  const loadList = useCallback(async (q: string, category: string, tag: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchCredentials(q, category, tag);
      setItems(res.items);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "加载账密列表失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadList(debouncedQuery, activeCategory, activeTag);
  }, [debouncedQuery, activeCategory, activeTag, loadList]);

  const handleSave = async (payload: CredentialFormPayload, id: number | null) => {
    if (id === null) {
      await createCredential(payload);
      onToast("账密条目已加密保存", "success");
    } else {
      await updateCredential(id, payload);
      onToast("账密条目已更新", "success");
    }
    await Promise.all([loadList(debouncedQuery, activeCategory, activeTag), loadMeta()]);
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setConfirmDeleting(true);
    try {
      await deleteCredential(deletingItem.id);
      const name = deletingItem.title;
      setDeletingItem(null);
      onToast(`已删除「${name}」`, "success");
      await Promise.all([loadList(debouncedQuery, activeCategory, activeTag), loadMeta()]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除失败", "error");
    } finally {
      setConfirmDeleting(false);
    }
  };

  const hasFilters = Boolean(searchInput.trim() || activeCategory || activeTag);

  return (
    <section className="space-y-4 sm:space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchRef}
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="搜索账密名称、账号、分类或备注…"
            className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-9 pl-10 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:h-9 sm:text-sm"
          />
          {searchInput ? (
            <button
              type="button"
              onClick={() => setSearchInput("")}
              aria-label="清空搜索"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            独立加密库 · 共 {items.length} 条
          </span>
          <button
            type="button"
            onClick={() => {
              setEditingItem(null);
              setModalOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 active:scale-[0.98] sm:px-4 sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            <span>新建账密</span>
          </button>
        </div>
      </div>

      {/* Category & Tag Filters */}
      {categories.length > 0 || activeCategory || tags.length > 0 || activeTag ? (
        <div className="space-y-2">
          {categories.length > 0 || activeCategory ? (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap sm:overflow-visible">
              <button
                type="button"
                onClick={() => setActiveCategory("")}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  activeCategory === ""
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                全部分类
              </button>
              {categories.map((cat) => {
                const selected = activeCategory === cat.name;
                return (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() => setActiveCategory(selected ? "" : cat.name)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      selected
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "border border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-700"
                    }`}
                  >
                    {cat.name}
                    <span className={`ml-1.5 ${selected ? "opacity-80" : "text-slate-400"}`}>
                      {cat.count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {tags.length > 0 || activeTag ? (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar sm:flex-wrap sm:overflow-visible">
              <span className="shrink-0 text-[11px] text-slate-400">标签：</span>
              {tags.map((t) => {
                const selected = activeTag === t.name;
                return (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => setActiveTag(selected ? "" : t.name)}
                    className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      selected
                        ? "bg-slate-800 text-white"
                        : "bg-slate-200/70 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                    }`}
                  >
                    #{t.name}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {loadError ? (
        <div className="flex items-center justify-between rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadList(debouncedQuery, activeCategory, activeTag)}
            className="rounded-lg bg-white px-3 py-1 text-xs font-medium text-rose-700 shadow-xs"
          >
            重试
          </button>
        </div>
      ) : null}

      {/* List */}
      {loading && items.length === 0 ? (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="h-36 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-4" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300/90 bg-white px-6 py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-500">
            <KeyRound className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900">
            {hasFilters ? "没有找到匹配的账密条目" : "独立加密账密库还是空的"}
          </h2>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-500">
            {hasFilters
              ? "试试调整关键词、分类或标签筛选条件。"
              : "适合收纳服务器 SSH、API Key、银行卡、各类 App 账号与恢复码，内置随机强密码生成器与一键复制。"}
          </p>
          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setActiveCategory("");
                setActiveTag("");
              }}
              className="mt-5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              清空筛选
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setModalOpen(true);
              }}
              className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              新建第一条加密账密
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {items.map((item) => (
            <CredentialItem
              key={item.id}
              item={item}
              activeTag={activeTag}
              onSelectTag={setActiveTag}
              onEdit={(target) => {
                setEditingItem(target);
                setModalOpen(true);
              }}
              onDelete={(target) => setDeletingItem(target)}
              onToast={onToast}
            />
          ))}
        </div>
      )}

      <CredentialModal
        open={modalOpen}
        editingItem={editingItem}
        existingTags={tags}
        onClose={() => {
          setModalOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSave}
      />

      {deletingItem ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
          role="alertdialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !confirmDeleting) setDeletingItem(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900">确认删除这条账密？</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  即将永久删除「<span className="font-medium text-slate-700">{deletingItem.title}</span>」的加密记录，删除后无法恢复。
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={confirmDeleting}
                onClick={() => setDeletingItem(null)}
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
