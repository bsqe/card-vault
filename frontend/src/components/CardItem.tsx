import { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Trash2,
  User,
} from "lucide-react";
import { revealCardPassword } from "../api/client";
import type { CardRecord } from "../types/card";
import { copyToClipboard } from "../utils/clipboard";
import { CardCover, extractHostname } from "./CardCover";
import type { ToastTone } from "./Toast";

interface CardItemProps {
  card: CardRecord;
  activeTag: string;
  onSelectTag: (tag: string) => void;
  onEdit: (card: CardRecord) => void;
  onDelete: (card: CardRecord) => void;
  onToast: (text: string, tone?: ToastTone) => void;
}

export function CardItem({
  card,
  activeTag,
  onSelectTag,
  onEdit,
  onDelete,
  onToast,
}: CardItemProps) {
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [loadingReveal, setLoadingReveal] = useState(false);
  const [copiedField, setCopiedField] = useState<"username" | "password" | null>(null);
  const [notesExpanded, setNotesExpanded] = useState(false);

  const copiedTimerRef = useRef<number | null>(null);

  // Clear in-memory decrypted secret whenever card updates or unmounts.
  useEffect(() => {
    setRevealedPassword(null);
    setPasswordVisible(false);
  }, [card.id, card.updated_at, card.has_password]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const flashCopied = (field: "username" | "password") => {
    setCopiedField(field);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedField(null);
    }, 1800);
  };

  const handleCopyUsername = async () => {
    if (!card.username) {
      return;
    }
    const res = await copyToClipboard(card.username);
    if (res.ok) {
      flashCopied("username");
      onToast("账号已复制", "success");
    } else {
      onToast("当前浏览器禁止自动复制，请长按选中账号复制", "error");
    }
  };

  const handleTogglePassword = async () => {
    if (!card.has_password) {
      return;
    }
    if (passwordVisible) {
      setPasswordVisible(false);
      return;
    }
    if (revealedPassword !== null) {
      setPasswordVisible(true);
      return;
    }
    setLoadingReveal(true);
    try {
      const data = await revealCardPassword(card.id);
      setRevealedPassword(data.password);
      setPasswordVisible(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "密码解密失败", "error");
    } finally {
      setLoadingReveal(false);
    }
  };

  const handleCopyPassword = async () => {
    if (!card.has_password) {
      return;
    }
    // Copy synchronously when already in memory (best reliability on mobile HTTP).
    if (revealedPassword !== null) {
      const res = await copyToClipboard(revealedPassword);
      if (res.ok) {
        flashCopied("password");
        onToast("密码已复制", "success");
      } else {
        setPasswordVisible(true);
        onToast("自动复制受限，已展开密码，请长按手动复制", "info");
      }
      return;
    }

    setLoadingReveal(true);
    try {
      const data = await revealCardPassword(card.id);
      setRevealedPassword(data.password);
      const res = await copyToClipboard(data.password);
      if (res.ok) {
        flashCopied("password");
        onToast("密码已复制", "success");
      } else {
        // Fallback: reveal password so user can immediately tap copy again synchronously.
        setPasswordVisible(true);
        onToast("浏览器限制异步复制，请再点一次复制按钮或长按复制", "info");
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "获取密码失败", "error");
    } finally {
      setLoadingReveal(false);
    }
  };

  const hostname = extractHostname(card.url);
  const hasCredentials = Boolean(card.username || card.has_password);

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs transition duration-200 hover:border-slate-300 hover:shadow-md hover:shadow-slate-200/70">
      {/* Cover area */}
      <div className="relative">
        {card.url ? (
          <a
            href={card.url}
            target="_blank"
            rel="noopener noreferrer"
            className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            title={`在新标签页打开 ${card.url}`}
          >
            <CardCover title={card.title} url={card.url} coverUrl={card.cover_url} />
            <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-slate-900/65 px-2.5 py-1 text-[11px] font-medium text-white opacity-95 backdrop-blur-xs transition sm:opacity-0 sm:group-hover:opacity-100">
              <ExternalLink className="h-3 w-3" />
              访问
            </span>
          </a>
        ) : (
          <CardCover title={card.title} url={card.url} coverUrl={card.cover_url} />
        )}

        {/* Quick Edit / Delete floating actions */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onEdit(card)}
            aria-label={`编辑 ${card.title}`}
            title="编辑卡片"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-xs backdrop-blur-xs transition hover:bg-white hover:text-indigo-600 active:scale-95"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(card)}
            aria-label={`删除 ${card.title}`}
            title="删除卡片"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-xs backdrop-blur-xs transition hover:bg-rose-50 hover:text-rose-600 active:scale-95"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Card Body */}
      <div className="flex flex-1 flex-col gap-3 p-4">
        {/* Title & URL */}
        <div className="min-w-0">
          {card.url ? (
            <a
              href={card.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group/link inline-flex max-w-full items-center gap-1.5 text-base font-semibold text-slate-900 transition hover:text-indigo-600"
            >
              <span className="truncate">{card.title}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover/link:text-indigo-500" />
            </a>
          ) : (
            <h3 className="truncate text-base font-semibold text-slate-900">{card.title}</h3>
          )}

          {card.url ? (
            <p className="mt-0.5 truncate text-xs text-slate-400" title={card.url}>
              {hostname || card.url}
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-slate-400">无网址 · 纯账密</p>
          )}
        </div>

        {/* Credential Box */}
        {hasCredentials ? (
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/90 p-2.5">
            {card.username ? (
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span
                    className="truncate font-mono text-xs text-slate-700 select-all"
                    title={card.username}
                  >
                    {card.username}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyUsername}
                  className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition active:scale-95 ${
                    copiedField === "username"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-600"
                  }`}
                >
                  {copiedField === "username" ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      复制账号
                    </>
                  )}
                </button>
              </div>
            ) : null}

            {card.has_password ? (
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {passwordVisible && revealedPassword !== null ? (
                    <span
                      className="truncate font-mono text-xs font-medium text-indigo-700 select-all"
                      title={revealedPassword}
                    >
                      {revealedPassword}
                    </span>
                  ) : (
                    <span className="font-mono text-xs tracking-widest text-slate-500">
                      ••••••••
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleTogglePassword}
                    disabled={loadingReveal}
                    aria-label={passwordVisible ? "隐藏密码" : "显示密码"}
                    title={passwordVisible ? "隐藏密码" : "显示密码"}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-indigo-200 hover:text-indigo-600 active:scale-95 disabled:opacity-60"
                  >
                    {loadingReveal ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : passwordVisible ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyPassword}
                    disabled={loadingReveal}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition active:scale-95 disabled:opacity-60 ${
                      copiedField === "password"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-600"
                    }`}
                  >
                    {copiedField === "password" ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        复制密码
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Notes */}
        {card.notes ? (
          <button
            type="button"
            onClick={() => setNotesExpanded((prev) => !prev)}
            className="text-left text-xs leading-relaxed text-slate-500 transition hover:text-slate-700"
            title="点击展开或收起备注"
          >
            <p className={notesExpanded ? "whitespace-pre-wrap break-words" : "line-clamp-2 break-words"}>
              {card.notes}
            </p>
          </button>
        ) : null}

        {/* Tags */}
        {card.tags.length > 0 ? (
          <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
            {card.tags.map((tag) => {
              const isSelected = activeTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectTag(isSelected ? "" : tag)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                    isSelected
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
      </div>
    </article>
  );
}
