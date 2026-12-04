import { Tag } from "lucide-react";
import type { TagItem } from "../types/card";

interface TagFilterBarProps {
  tags: TagItem[];
  activeTag: string;
  totalCards: number;
  onSelectTag: (tag: string) => void;
}

export function TagFilterBar({
  tags,
  activeTag,
  totalCards,
  onSelectTag,
}: TagFilterBarProps) {
  if (tags.length === 0 && !activeTag) {
    return null;
  }

  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap sm:overflow-visible">
      <span className="hidden items-center gap-1 text-xs font-medium text-slate-400 sm:inline-flex">
        <Tag className="h-3.5 w-3.5" />
        标签
      </span>

      <button
        type="button"
        onClick={() => onSelectTag("")}
        className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${
          activeTag === ""
            ? "bg-indigo-600 text-white shadow-xs"
            : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
        }`}
      >
        全部
        {activeTag === "" ? (
          <span className="ml-1.5 opacity-80">{totalCards}</span>
        ) : null}
      </button>

      {tags.map((item) => {
        const selected = activeTag === item.name;
        return (
          <button
            key={item.name}
            type="button"
            onClick={() => onSelectTag(selected ? "" : item.name)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${
              selected
                ? "bg-indigo-600 text-white shadow-xs"
                : "border border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-700"
            }`}
          >
            <span>{item.name}</span>
            <span className={`ml-1.5 ${selected ? "opacity-80" : "text-slate-400"}`}>
              {item.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
