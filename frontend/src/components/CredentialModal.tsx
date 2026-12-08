import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Loader2, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import {
  CREDENTIAL_CATEGORIES,
  type CountItem,
  type CredentialFormPayload,
  type CredentialRecord,
} from "../types/credential";
import { generateStrongPassword } from "../utils/passwordGen";

interface CredentialModalProps {
  open: boolean;
  editingItem: CredentialRecord | null;
  existingTags: CountItem[];
  onClose: () => void;
  onSave: (payload: CredentialFormPayload, id: number | null) => Promise<void>;
}

function splitTagsInput(raw: string): string[] {
  return raw
    .split(/[,，;；]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function CredentialModal({
  open,
  editingItem,
  existingTags,
  onClose,
  onSave,
}: CredentialModalProps) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<string>(CREDENTIAL_CATEGORIES[0]);
  const [account, setAccount] = useState("");
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [clearSecret, setClearSecret] = useState(false);
  const [extra, setExtra] = useState("");
  const [clearExtra, setClearExtra] = useState(false);
  const [url, setUrl] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [notes, setNotes] = useState("");

  // Password generator controls
  const [genOpen, setGenOpen] = useState(false);
  const [genLength, setGenLength] = useState(16);
  const [genUpper, setGenUpper] = useState(true);
  const [genDigits, setGenDigits] = useState(true);
  const [genSymbols, setGenSymbols] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(editingItem?.title ?? "");
    setCategory(editingItem?.category ?? CREDENTIAL_CATEGORIES[0]);
    setAccount(editingItem?.account ?? "");
    setSecret("");
    setShowSecret(false);
    setClearSecret(false);
    setExtra("");
    setClearExtra(false);
    setUrl(editingItem?.url ?? "");
    setTags(editingItem?.tags ?? []);
    setTagDraft("");
    setNotes(editingItem?.notes ?? "");
    setGenOpen(false);
    setError(null);
    setSubmitting(false);

    const timer = window.setTimeout(() => {
      titleInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open, editingItem]);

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

  const handleGeneratePassword = () => {
    const generated = generateStrongPassword({
      length: genLength,
      includeUpper: genUpper,
      includeDigits: genDigits,
      includeSymbols: genSymbols,
    });
    setClearSecret(false);
    setSecret(generated);
    setShowSecret(true);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("请填写条目名称");
      titleInputRef.current?.focus();
      return;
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
          category: category.trim() || CREDENTIAL_CATEGORIES[0],
          account: account.trim(),
          secret,
          extra,
          clearSecret: secret === "" ? clearSecret : false,
          clearExtra: extra === "" ? clearExtra : false,
          url: url.trim(),
          tags: mergedTags,
          notes: notes.trim(),
        },
        editingItem?.id ?? null
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请重试");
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
      aria-labelledby="credential-modal-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-h-[90vh] sm:max-w-lg sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="credential-modal-title" className="text-base font-semibold text-slate-900">
              {editingItem ? "编辑加密账密" : "新建加密账密"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              密码与加密附加信息均使用 Fernet 独立加密落库
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭弹窗"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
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
              <label htmlFor="cred-title" className="mb-1 block text-xs font-medium text-slate-700">
                条目名称 <span className="text-rose-500">*</span>
              </label>
              <input
                ref={titleInputRef}
                id="cred-title"
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：阿里云 Root、招商银行卡、OpenAI API Key"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
              />
            </div>

            {/* Category Pills */}
            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-700">分类</span>
              <div className="flex flex-wrap gap-1.5">
                {CREDENTIAL_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      category === cat
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "border border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/60"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Account */}
            <div>
              <label htmlFor="cred-account" className="mb-1 block text-xs font-medium text-slate-700">
                账号 / 用户名 / 卡号（选填）
              </label>
              <input
                id="cred-account"
                type="text"
                autoComplete="off"
                maxLength={200}
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                placeholder="邮箱、手机号、SSH 用户名或 IP"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
              />
            </div>

            {/* Secret + Strong Password Generator */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="cred-secret" className="text-xs font-medium text-slate-700">
                  密码 / API 密钥（加密存储）
                </label>
                <button
                  type="button"
                  onClick={() => setGenOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 transition hover:bg-indigo-50"
                >
                  <Sparkles className="h-3 w-3" />
                  {genOpen ? "收起生成器" : "随机强密码"}
                </button>
              </div>

              <div className="relative">
                <input
                  id="cred-secret"
                  type={showSecret ? "text" : "password"}
                  autoComplete="new-password"
                  maxLength={2000}
                  disabled={clearSecret}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder={
                    editingItem?.has_secret ? "留空则保持原加密密码不变" : "输入密码或 API Key"
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-10 pl-3.5 font-mono text-base text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((prev) => !prev)}
                  aria-label={showSecret ? "隐藏密码" : "显示密码"}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600"
                >
                  {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {genOpen ? (
                <div className="mt-2 space-y-2.5 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3">
                  <div className="flex items-center justify-between text-xs text-slate-700">
                    <span>长度：{genLength} 位</span>
                    <input
                      type="range"
                      min={12}
                      max={28}
                      value={genLength}
                      onChange={(e) => setGenLength(Number(e.target.value))}
                      className="w-36 accent-indigo-600"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                      <label className="inline-flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={genUpper}
                          onChange={(e) => setGenUpper(e.target.checked)}
                          className="rounded border-slate-300 text-indigo-600"
                        />
                        大写
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={genDigits}
                          onChange={(e) => setGenDigits(e.target.checked)}
                          className="rounded border-slate-300 text-indigo-600"
                        />
                        数字
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={genSymbols}
                          onChange={(e) => setGenSymbols(e.target.checked)}
                          className="rounded border-slate-300 text-indigo-600"
                        />
                        符号
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={handleGeneratePassword}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700"
                    >
                      <RefreshCw className="h-3 w-3" />
                      生成并填入
                    </button>
                  </div>
                </div>
              ) : null}

              {editingItem?.has_secret ? (
                <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-500">
                  <input
                    type="checkbox"
                    checked={clearSecret}
                    onChange={(e) => {
                      setClearSecret(e.target.checked);
                      if (e.target.checked) setSecret("");
                    }}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600"
                  />
                  清空已保存的密码/密钥
                </label>
              ) : null}
            </div>

            {/* Encrypted Extra Notes */}
            <div>
              <label htmlFor="cred-extra" className="mb-1 block text-xs font-medium text-slate-700">
                加密附加信息（选填，同样加密落库）
              </label>
              <textarea
                id="cred-extra"
                rows={2}
                maxLength={5000}
                disabled={clearExtra}
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
                placeholder={
                  editingItem?.has_extra
                    ? "已保存加密附加信息（留空保持不变）"
                    : "如：恢复码、2FA 备用码、密保答案、PIN 等敏感信息"
                }
                className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none disabled:bg-slate-100 sm:text-sm"
              />
              {editingItem?.has_extra ? (
                <label className="mt-1 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-500">
                  <input
                    type="checkbox"
                    checked={clearExtra}
                    onChange={(e) => {
                      setClearExtra(e.target.checked);
                      if (e.target.checked) setExtra("");
                    }}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600"
                  />
                  清空已保存的加密附加信息
                </label>
              ) : null}
            </div>

            {/* Optional URL */}
            <div>
              <label htmlFor="cred-url" className="mb-1 block text-xs font-medium text-slate-700">
                关联网址（选填）
              </label>
              <input
                id="cred-url"
                type="text"
                inputMode="url"
                maxLength={2048}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="可留空；未填协议自动补全 https://"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
              />
            </div>

            {/* Tags */}
            <div>
              <label htmlFor="cred-tags" className="mb-1 block text-xs font-medium text-slate-700">
                标签（支持多标签）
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
                  id="cred-tags"
                  type="text"
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "," || e.key === "，") {
                      e.preventDefault();
                      addTagsFromText(tagDraft);
                    }
                  }}
                  placeholder="输入标签后回车，如：核心、工作"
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

            {/* Plain Notes */}
            <div>
              <label htmlFor="cred-notes" className="mb-1 block text-xs font-medium text-slate-700">
                普通备注（选填，支持搜索）
              </label>
              <textarea
                id="cred-notes"
                rows={2}
                maxLength={5000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="例如：绑定手机号尾号、用途说明等非敏感信息"
                className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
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
              {submitting ? "保存中..." : editingItem ? "保存修改" : "保存账密"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
