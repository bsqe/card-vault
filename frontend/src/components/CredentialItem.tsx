import { useEffect, useRef, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  FileLock2,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Server,
  Shield,
  Trash2,
  User,
} from "lucide-react";
import { revealCredential } from "../api/client";
import type { CredentialRecord } from "../types/credential";
import { copyToClipboard } from "../utils/clipboard";
import { extractHostname } from "./CardCover";
import type { ToastTone } from "./Toast";

interface CredentialItemProps {
  item: CredentialRecord;
  activeTag: string;
  onSelectTag: (tag: string) => void;
  onEdit: (item: CredentialRecord) => void;
  onDelete: (item: CredentialRecord) => void;
  onToast: (text: string, tone?: ToastTone) => void;
}

function CategoryIcon({ category }: { category: string }) {
  switch (category) {
    case "服务器":
      return <Server className="h-4 w-4 text-sky-600" />;
    case "API密钥":
      return <Code2 className="h-4 w-4 text-violet-600" />;
    case "金融支付":
      return <CreditCard className="h-4 w-4 text-amber-600" />;
    case "软件许可":
      return <Shield className="h-4 w-4 text-emerald-600" />;
    case "账号密码":
      return <KeyRound className="h-4 w-4 text-indigo-600" />;
    default:
      return <Lock className="h-4 w-4 text-slate-600" />;
  }
}

export function CredentialItem({
  item,
  activeTag,
  onSelectTag,
  onEdit,
  onDelete,
  onToast,
}: CredentialItemProps) {
  const [revealed, setRevealed] = useState<{ secret: string; extra: string } | null>(null);
  const [secretVisible, setSecretVisible] = useState(false);
  const [extraVisible, setExtraVisible] = useState(false);
  const [loadingReveal, setLoadingReveal] = useState(false);
  const [copiedField, setCopiedField] = useState<"account" | "secret" | "extra" | null>(null);

  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setRevealed(null);
    setSecretVisible(false);
    setExtraVisible(false);
  }, [item.id, item.updated_at, item.has_secret, item.has_extra]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const flashCopied = (field: "account" | "secret" | "extra") => {
    setCopiedField(field);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedField(null);
    }, 1800);
  };

  const ensureRevealed = async (): Promise<{ secret: string; extra: string } | null> => {
    if (revealed !== null) {
      return revealed;
    }
    setLoadingReveal(true);
    try {
      const data = await revealCredential(item.id);
      const result = { secret: data.secret, extra: data.extra };
      setRevealed(result);
      return result;
    } catch (err) {
      onToast(err instanceof Error ? err.message : "解密失败", "error");
      return null;
    } finally {
      setLoadingReveal(false);
    }
  };

  const handleCopyAccount = async () => {
    if (!item.account) return;
    const res = await copyToClipboard(item.account);
    if (res.ok) {
      flashCopied("account");
      onToast("账号已复制", "success");
    } else {
      onToast("当前浏览器限制自动复制，请长按选中复制", "error");
    }
  };

  const handleToggleSecret = async () => {
    if (!item.has_secret) return;
    if (secretVisible) {
      setSecretVisible(false);
      return;
    }
    const data = await ensureRevealed();
    if (data) {
      setSecretVisible(true);
    }
  };

  const handleCopySecret = async () => {
    if (!item.has_secret) return;
    if (revealed !== null) {
      const res = await copyToClipboard(revealed.secret);
      if (res.ok) {
        flashCopied("secret");
        onToast("密码/密钥已复制", "success");
      } else {
        setSecretVisible(true);
        onToast("自动复制受限，已展开明文，请长按手动复制", "info");
      }
      return;
    }
    const data = await ensureRevealed();
    if (!data) return;
    const res = await copyToClipboard(data.secret);
    if (res.ok) {
      flashCopied("secret");
      onToast("密码/密钥已复制", "success");
    } else {
      setSecretVisible(true);
      onToast("浏览器限制异步复制，请再点一次复制按钮", "info");
    }
  };

  const handleToggleExtra = async () => {
    if (!item.has_extra) return;
    if (extraVisible) {
      setExtraVisible(false);
      return;
    }
    const data = await ensureRevealed();
    if (data) {
      setExtraVisible(true);
    }
  };

  const handleCopyExtra = async () => {
    if (!item.has_extra) return;
    const data = await ensureRevealed();
    if (!data) return;
    const res = await copyToClipboard(data.extra);
    if (res.ok) {
      flashCopied("extra");
      onToast("加密附加信息已复制", "success");
    } else {
      setExtraVisible(true);
      onToast("自动复制受限，已展开内容供手动复制", "info");
    }
  };

  const hostname = extractHostname(item.url);

  return (
    <article className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition duration-150 hover:border-slate-300 hover:shadow-sm">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50">
            <CategoryIcon category={item.category} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-sm font-semibold text-slate-900 sm:text-base">
                {item.title}
              </h3>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {item.category}
              </span>
            </div>
            {item.url ? (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 inline-flex max-w-full items-center gap-1 text-xs text-slate-400 transition hover:text-indigo-600"
              >
                <span className="truncate">{hostname || item.url}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onEdit(item)}
            aria-label={`编辑 ${item.title}`}
            title="编辑账密"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(item)}
            aria-label={`删除 ${item.title}`}
            title="删除账密"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Encrypted Credential Panel */}
      <div className="mt-3 space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/90 p-2.5">
        {item.account ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span
                className="truncate font-mono text-xs text-slate-700 select-all"
                title={item.account}
              >
                {item.account}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyAccount}
              className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition active:scale-95 ${
                copiedField === "account"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-600"
              }`}
            >
              {copiedField === "account" ? (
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

        {item.has_secret ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              {secretVisible && revealed !== null ? (
                <span
                  className="truncate font-mono text-xs font-medium text-indigo-700 select-all"
                  title={revealed.secret}
                >
                  {revealed.secret}
                </span>
              ) : (
                <span className="font-mono text-xs tracking-widest text-slate-500">
                  ••••••••••••
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleSecret}
                disabled={loadingReveal}
                aria-label={secretVisible ? "隐藏密码" : "显示密码"}
                title={secretVisible ? "隐藏密码" : "显示密码"}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-indigo-200 hover:text-indigo-600 disabled:opacity-60"
              >
                {loadingReveal ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : secretVisible ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={handleCopySecret}
                disabled={loadingReveal}
                className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition active:scale-95 disabled:opacity-60 ${
                  copiedField === "secret"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-600"
                }`}
              >
                {copiedField === "secret" ? (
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

        {item.has_extra ? (
          <div className="border-t border-slate-200/70 pt-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleToggleExtra}
                disabled={loadingReveal}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-700"
              >
                <FileLock2 className="h-3.5 w-3.5" />
                <span>{extraVisible ? "收起加密附加信息" : "查看加密附加信息（恢复码/密保等）"}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyExtra}
                disabled={loadingReveal}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition ${
                  copiedField === "extra"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-600"
                }`}
              >
                {copiedField === "extra" ? (
                  <>
                    <Check className="h-3 w-3" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    复制
                  </>
                )}
              </button>
            </div>
            {extraVisible && revealed !== null ? (
              <pre className="mt-2 max-h-36 overflow-auto rounded-lg border border-indigo-100 bg-white p-2.5 font-mono text-xs whitespace-pre-wrap break-all text-slate-700 select-all">
                {revealed.extra}
              </pre>
            ) : null}
          </div>
        ) : null}

        {!item.account && !item.has_secret && !item.has_extra ? (
          <p className="text-xs text-slate-400">未录入账号或密钥内容</p>
        ) : null}
      </div>

      {/* Plain Notes */}
      {item.notes ? (
        <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed break-words text-slate-500">
          {item.notes}
        </p>
      ) : null}

      {/* Tags */}
      {item.tags.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {item.tags.map((tag) => {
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
    </article>
  );
}
