import { useCallback, useEffect, useRef, useState } from "react";
import {
  ClipboardPaste,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { CardFormPayload, CardRecord, TagItem } from "../types/card";

const MAX_COVER_BYTES = 10 * 1024 * 1024;

interface CardModalProps {
  open: boolean;
  editingCard: CardRecord | null;
  existingTags: TagItem[];
  onClose: () => void;
  onSave: (payload: CardFormPayload, cardId: number | null) => Promise<void>;
}

function splitTagsInput(raw: string): string[] {
  return raw
    .split(/[,，;；]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function CardModal({
  open,
  editingCard,
  existingTags,
  onClose,
  onSave,
}: CardModalProps) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [clearPassword, setClearPassword] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [notes, setNotes] = useState("");

  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [coverHint, setCoverHint] = useState<string | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  // Sync form state whenever modal opens or switches target card.
  useEffect(() => {
    if (!open) {
      return;
    }
    setTitle(editingCard?.title ?? "");
    setUrl(editingCard?.url ?? "");
    setUsername(editingCard?.username ?? "");
    setPassword("");
    setShowPassword(false);
    setClearPassword(false);
    setTags(editingCard?.tags ?? []);
    setTagDraft("");
    setNotes(editingCard?.notes ?? "");
    setCoverFile(null);
    setCoverHint(null);
    setRemoveCover(false);
    setIsDragging(false);
    setError(null);
    setSubmitting(false);

    const timer = window.setTimeout(() => {
      titleInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open, editingCard]);

  // Manage local object URL for selected/pasted cover file.
  useEffect(() => {
    if (!coverFile) {
      setCoverPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(coverFile);
    setCoverPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [coverFile]);

  const applyCoverFile = useCallback((file: File, source: "picker" | "paste" | "drop") => {
    if (!file.type.startsWith("image/")) {
      setError("请选择或粘贴有效的图片文件（PNG / JPEG / WebP / GIF / BMP）");
      return;
    }
    if (file.size > MAX_COVER_BYTES) {
      setError("图片超过 10MB 限制，请压缩后再试");
      return;
    }

    const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
    const namedFile = file.name
      ? file
      : new File([file], `clipboard-screenshot.${ext}`, { type: file.type });

    setError(null);
    setCoverFile(namedFile);
    setRemoveCover(false);
    setCoverHint(
      source === "paste"
        ? "已从剪贴板粘贴截图，保存后自动压缩为 WebP"
        : source === "drop"
          ? `已拖入图片：${namedFile.name}`
          : `已选择图片：${namedFile.name}`
    );
  }, []);

  // Global paste listener while modal is open so Ctrl+V works anywhere in the dialog.
  useEffect(() => {
    if (!open) {
      return;
    }

    const handlePaste = (event: ClipboardEvent) => {
      const clipboard = event.clipboardData;
      if (!clipboard) {
        return;
      }

      let imageFile: File | null = null;
      if (clipboard.items) {
        for (let i = 0; i < clipboard.items.length; i += 1) {
          const item = clipboard.items[i];
          if (item.kind === "file" && item.type.startsWith("image/")) {
            imageFile = item.getAsFile();
            break;
          }
        }
      }
      if (!imageFile && clipboard.files && clipboard.files.length > 0) {
        for (let i = 0; i < clipboard.files.length; i += 1) {
          const candidate = clipboard.files[i];
          if (candidate.type.startsWith("image/")) {
            imageFile = candidate;
            break;
          }
        }
      }

      if (imageFile) {
        event.preventDefault();
        applyCoverFile(imageFile, "paste");
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    };

    window.addEventListener("paste", handlePaste);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("paste", handlePaste);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, submitting, onClose, applyCoverFile]);

  if (!open) {
    return null;
  }

  const addTagsFromText = (raw: string) => {
    const incoming = splitTagsInput(raw);
    if (incoming.length === 0) {
      return;
    }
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

  const removeTag = (target: string) => {
    setTags((prev) => prev.filter((item) => item !== target));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("请填写网站名称");
      titleInputRef.current?.focus();
      return;
    }

    // Merge any unsubmitted text left in tagDraft so users don't lose typed tags.
    const mergedTags = [...tags];
    for (const extra of splitTagsInput(tagDraft)) {
      if (!mergedTags.includes(extra) && mergedTags.length < 20) {
        mergedTags.push(extra);
      }
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSave(
        {
          title: cleanTitle,
          url: url.trim(),
          username: username.trim(),
          password,
          clearPassword: password === "" ? clearPassword : false,
          tags: mergedTags,
          notes: notes.trim(),
          coverFile,
          removeCover,
        },
        editingCard?.id ?? null
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const activePreviewUrl = coverPreviewUrl ?? (!removeCover ? editingCard?.cover_url ?? null : null);
  const suggestedTags = existingTags.filter((item) => !tags.includes(item.name));

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="card-modal-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-h-[90vh] sm:max-w-lg sm:rounded-2xl">
        {/* Sticky Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="card-modal-title" className="text-base font-semibold text-slate-900">
              {editingCard ? "编辑网站卡片" : "新建网站卡片"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              支持在此窗口直接按 Ctrl+V 粘贴剪贴板截图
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

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </div>
            ) : null}

            {/* Cover Upload & Paste Zone */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">预览封面图（可选）</label>
                <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600">
                  <ClipboardPaste className="h-3 w-3" />
                  Ctrl+V 贴图
                </span>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
                className="hidden"
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  if (picked) {
                    applyCoverFile(picked, "picker");
                  }
                  event.target.value = "";
                }}
              />

              {activePreviewUrl ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) {
                      applyCoverFile(file, "drop");
                    }
                  }}
                  className={`relative overflow-hidden rounded-xl border transition ${
                    isDragging ? "border-indigo-500 ring-2 ring-indigo-200" : "border-slate-200"
                  }`}
                >
                  <img
                    src={activePreviewUrl}
                    alt="封面预览"
                    className="aspect-[16/9] w-full bg-slate-100 object-cover"
                  />
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-3 py-2">
                    <span className="truncate text-[11px] text-slate-500">
                      {coverHint ?? "当前封面（可直接 Ctrl+V 替换）"}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-200 hover:text-indigo-600"
                      >
                        换图
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCoverFile(null);
                          setCoverHint(null);
                          setRemoveCover(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-600 transition hover:bg-rose-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        移除
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) {
                      applyCoverFile(file, "drop");
                    }
                  }}
                  className={`flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
                    isDragging
                      ? "border-indigo-500 bg-indigo-50/70"
                      : "border-slate-200 bg-slate-50/70 hover:border-indigo-300 hover:bg-indigo-50/40"
                  }`}
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-indigo-600 shadow-xs">
                    <ImagePlus className="h-5 w-5" />
                  </div>
                  <p className="mt-2.5 text-xs font-medium text-slate-700">
                    点击选择图片、拖拽到此，或直接 Ctrl+V 粘贴截图
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    不上传时自动生成简洁占位封面 · 服务端自动压缩为 WebP
                  </p>
                </button>
              )}
            </div>

            {/* Title */}
            <div>
              <label htmlFor="card-title" className="mb-1 block text-xs font-medium text-slate-700">
                网站名称 <span className="text-rose-500">*</span>
              </label>
              <input
                ref={titleInputRef}
                id="card-title"
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：阿里云控制台、NAS 管理页、招商银行"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
              />
            </div>

            {/* URL */}
            <div>
              <label htmlFor="card-url" className="mb-1 block text-xs font-medium text-slate-700">
                网址链接（选填）
              </label>
              <input
                id="card-url"
                type="text"
                inputMode="url"
                maxLength={2048}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="可留空；如 github.com（未填协议自动补全 https://）"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
              />
            </div>

            {/* Username & Password */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="card-username"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  账号（选填）
                </label>
                <input
                  id="card-username"
                  type="text"
                  autoComplete="off"
                  maxLength={200}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="邮箱 / 用户名 / 手机号"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="card-password"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  密码（加密存储）
                </label>
                <div className="relative">
                  <input
                    id="card-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    maxLength={500}
                    disabled={clearPassword}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      editingCard?.has_password
                        ? "留空则保持原密码不变"
                        : "输入密码（可留空）"
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-10 pl-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "隐藏输入密码" : "显示输入密码"}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                {editingCard?.has_password ? (
                  <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-500">
                    <input
                      type="checkbox"
                      checked={clearPassword}
                      onChange={(e) => {
                        setClearPassword(e.target.checked);
                        if (e.target.checked) {
                          setPassword("");
                        }
                      }}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                    />
                    清空已保存的加密密码
                  </label>
                ) : null}
              </div>
            </div>

            {/* Tags */}
            <div>
              <label htmlFor="card-tags" className="mb-1 block text-xs font-medium text-slate-700">
                分类标签（支持多标签）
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
                        onClick={() => removeTag(tag)}
                        aria-label={`移除标签 ${tag}`}
                        className="rounded-sm text-indigo-400 hover:text-indigo-700"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}

              <div className="flex gap-2">
                <input
                  id="card-tags"
                  type="text"
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "," || e.key === "，") {
                      e.preventDefault();
                      addTagsFromText(tagDraft);
                    }
                  }}
                  placeholder="输入标签后按回车，如：服务器、常用"
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => addTagsFromText(tagDraft)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加
                </button>
              </div>

              {suggestedTags.length > 0 ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-400">已有标签：</span>
                  {suggestedTags.slice(0, 12).map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => addTagsFromText(item.name)}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      + {item.name}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Notes */}
            <div>
              <label htmlFor="card-notes" className="mb-1 block text-xs font-medium text-slate-700">
                备注（选填）
              </label>
              <textarea
                id="card-notes"
                rows={3}
                maxLength={5000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="记录二次验证说明、到期时间、内网端口等备注信息…"
                className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:text-sm"
              />
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {submitting ? "保存中..." : editingCard ? "保存修改" : "创建卡片"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
