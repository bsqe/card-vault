import { useEffect, useState } from "react";
import { Globe, KeyRound } from "lucide-react";

interface CardCoverProps {
  title: string;
  url: string;
  coverUrl: string | null;
}

const PALETTES = [
  "from-indigo-500 via-indigo-600 to-violet-700",
  "from-sky-500 via-blue-600 to-indigo-700",
  "from-emerald-500 via-teal-600 to-cyan-700",
  "from-slate-600 via-slate-700 to-slate-900",
  "from-amber-500 via-orange-500 to-rose-600",
  "from-violet-500 via-purple-600 to-indigo-700",
  "from-cyan-500 via-sky-600 to-blue-700",
  "from-rose-500 via-pink-600 to-fuchsia-700",
];

function hashIndex(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % PALETTES.length;
}

export function extractHostname(url: string): string {
  if (!url) {
    return "";
  }
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return url;
  }
}

function getMonogram(title: string, hostname: string): string {
  const source = title.trim() || hostname.trim();
  if (!source) {
    return "V";
  }
  const chars = Array.from(source);
  const first = chars[0] ?? "V";
  // If ASCII letter/digit, show up to 2 chars; for CJK show 1 crisp char.
  if (/^[a-zA-Z0-9]$/.test(first) && chars[1] && /^[a-zA-Z0-9]$/.test(chars[1])) {
    return `${first}${chars[1]}`.toUpperCase();
  }
  return first.toUpperCase();
}

export function CardCover({ title, url, coverUrl }: CardCoverProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [coverUrl]);

  if (coverUrl && !imgFailed) {
    return (
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100">
        <img
          src={coverUrl}
          alt={`${title} 封面预览`}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-slate-900/25 to-transparent" />
      </div>
    );
  }

  const hostname = extractHostname(url);
  const gradient = PALETTES[hashIndex(`${title}|${hostname}`)];
  const monogram = getMonogram(title, hostname);

  return (
    <div
      className={`relative flex aspect-[16/10] w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br ${gradient} px-4 text-white`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.65) 1px, transparent 0)",
          backgroundSize: "18px 18px",
        }}
      />
      <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl border border-white/25 bg-white/15 text-xl font-bold tracking-tight shadow-sm backdrop-blur-xs">
        {monogram}
      </div>
      <div className="relative mt-2.5 flex max-w-full items-center gap-1.5 rounded-full bg-black/20 px-2.5 py-0.5 text-xs font-medium text-white/90 backdrop-blur-xs">
        {hostname ? (
          <>
            <Globe className="h-3 w-3 shrink-0 opacity-85" />
            <span className="truncate">{hostname}</span>
          </>
        ) : (
          <>
            <KeyRound className="h-3 w-3 shrink-0 opacity-85" />
            <span>纯账密条目</span>
          </>
        )}
      </div>
    </div>
  );
}
