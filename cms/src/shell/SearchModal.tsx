import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useNavigationController, useSideEntityController } from "@firecms/core";
import type { NavigationEntry } from "@firecms/core";
import { FileText, Loader2, RefreshCw, Search, Users, X } from "lucide-react";
import {
    filterSearchItems,
    loadBroadSearchRecords,
    navEntryToSearchItem,
    type SearchItem,
    type SearchKind,
} from "./globalSearch";
import { NavIcon } from "./navIcons";

const FILTERS: { id: "all" | SearchKind; label: string }[] = [
    { id: "all", label: "All" },
    { id: "family", label: "Families & members" },
    { id: "content", label: "Website content" },
    { id: "section", label: "Sections" },
];

function normalizeUrl(url: string): string {
    return url.startsWith("/") ? url : `/${url}`;
}

export function SearchModal({
    open,
    onClose,
    entries,
}: {
    open: boolean;
    onClose: () => void;
    entries: NavigationEntry[];
}) {
    const navigation = useNavigationController();
    const sideEntity = useSideEntityController();
    const navigate = useNavigate();

    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState<"all" | SearchKind>("all");
    const [activeIdx, setActiveIdx] = useState(0);
    const [records, setRecords] = useState<SearchItem[] | null>(null);
    const [loadingRecords, setLoadingRecords] = useState(false);

    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);

    const sectionItems = useMemo(() => entries.map(navEntryToSearchItem), [entries]);

    const fetchRecords = async () => {
        const cols = navigation.collections ?? [];
        if (!cols.length) return;
        setLoadingRecords(true);
        try {
            const loaded = await loadBroadSearchRecords(cols);
            setRecords(loaded);
        } finally {
            setLoadingRecords(false);
        }
    };

    useEffect(() => {
        if (!open) return;
        setQuery("");
        setFilter("all");
        setActiveIdx(0);
        setTimeout(() => inputRef.current?.focus(), 16);
        if (records === null && !loadingRecords) {
            void fetchRecords();
        }
    }, [open]);

    const allItems = useMemo(
        () => [...(records ?? []), ...sectionItems],
        [records, sectionItems]
    );

    const results = useMemo(() => {
        if (!query.trim() && filter === "all") {
            return sectionItems;
        }
        return filterSearchItems(allItems, query, filter, 40);
    }, [allItems, sectionItems, query, filter]);

    useEffect(() => {
        setActiveIdx(0);
    }, [query, filter, results.length]);

    useEffect(() => {
        const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`);
        el?.scrollIntoView({ block: "nearest" });
    }, [activeIdx]);

    if (!open) return null;

    const activate = (item: SearchItem) => {
        if (item.url) {
            navigate(normalizeUrl(item.url));
            onClose();
            return;
        }
        if (item.collectionPath && item.entityId) {
            const col = navigation.getCollection(item.collectionPath);
            if (col) {
                sideEntity.open({
                    path: item.collectionPath,
                    entityId: item.entityId,
                    collection: col,
                });
                onClose();
            }
        }
    };

    const grouped = (["family", "content", "section"] as SearchKind[])
        .map(kind => ({
            kind,
            label: kind === "family" ? "Families & members" : kind === "content" ? "Website content" : "Sections",
            items: results.filter(r => r.kind === kind),
        }))
        .filter(g => g.items.length > 0);

    // Flat index map so keyboard arrows step seamlessly across groups
    const flatIndex = new Map<string, number>();
    let cursor = 0;
    for (const g of grouped) {
        for (const it of g.items) {
            flatIndex.set(it.id, cursor++);
        }
    }
    const flatList = grouped.flatMap(g => g.items);

    return (
        <div
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-start justify-center pt-[8vh] sm:pt-[11vh] px-3 sm:px-4"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-label="Global CMS search"
        >
            <div
                className="cms-sheet-up w-full max-w-xl rounded-xl bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.12] dark:border-white/[0.14] shadow-2xl overflow-hidden flex flex-col max-h-[78vh]"
                onClick={e => e.stopPropagation()}
            >
                {/* Search Input Row */}
                <div className="h-12 px-3.5 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2.5 shrink-0">
                    <span className="text-text-disabled dark:text-text-disabled-dark shrink-0">
                        {loadingRecords
                            ? <Loader2 size={16} strokeWidth={1.6} className="animate-spin"/>
                            : <Search size={16} strokeWidth={1.6}/>}
                    </span>
                    <input
                        ref={inputRef}
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === "ArrowDown") {
                                e.preventDefault();
                                setActiveIdx(i => Math.min(flatList.length - 1, i + 1));
                            } else if (e.key === "ArrowUp") {
                                e.preventDefault();
                                setActiveIdx(i => Math.max(0, i - 1));
                            } else if (e.key === "Enter" && flatList[activeIdx]) {
                                e.preventDefault();
                                activate(flatList[activeIdx]);
                            } else if (e.key === "Escape") {
                                e.preventDefault();
                                onClose();
                            }
                        }}
                        placeholder="Search families, members, phone, events, sermons, or pages"
                        className="flex-1 min-w-0 bg-transparent border-0 text-sm text-text-primary dark:text-text-primary-dark outline-none focus:outline-none focus-visible:outline-none focus:ring-0 shadow-none placeholder:text-text-disabled dark:placeholder:text-text-disabled-dark"
                    />
                    {query && (
                        <button
                            type="button"
                            onClick={() => { setQuery(""); inputRef.current?.focus(); }}
                            aria-label="Clear search"
                            className="w-6 h-6 rounded flex items-center justify-center text-text-disabled dark:text-text-disabled-dark hover:bg-surface-100 dark:hover:bg-surface-accent-800"
                        >
                            <X size={14} strokeWidth={1.75}/>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.08] dark:border-white/[0.08] text-text-disabled dark:text-text-disabled-dark"
                    >
                        ESC
                    </button>
                </div>

                {/* Scope Filter Row */}
                <div className="px-3 py-2 border-b border-black/[0.07] dark:border-white/[0.07] bg-surface-50/70 dark:bg-surface-900/60 flex items-center justify-between gap-2 shrink-0 flex-wrap">
                    <div className="flex items-center gap-1 flex-wrap">
                        {FILTERS.map(f => {
                            const active = filter === f.id;
                            return (
                                <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => setFilter(f.id)}
                                    className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors ${
                                        active
                                            ? "bg-primary/12 dark:bg-primary/25 text-primary dark:text-[#e88b8b]"
                                            : "text-text-secondary dark:text-text-secondary-dark hover:bg-surface-100 dark:hover:bg-surface-accent-800"
                                    }`}
                                >
                                    {f.label}
                                </button>
                            );
                        })}
                    </div>
                    <button
                        type="button"
                        onClick={() => void fetchRecords()}
                        disabled={loadingRecords}
                        title="Refresh search index"
                        className="h-7 px-2 rounded-md text-[11px] text-text-disabled dark:text-text-disabled-dark hover:text-text-primary dark:hover:text-text-primary-dark inline-flex items-center gap-1 disabled:opacity-40"
                    >
                        <RefreshCw size={12} strokeWidth={1.6} className={loadingRecords ? "animate-spin" : ""}/>
                        <span className="hidden sm:inline">Refresh</span>
                    </button>
                </div>

                {/* Grouped Results */}
                <div ref={listRef} className="flex-1 overflow-y-auto p-2 flex flex-col gap-3">
                    {grouped.length === 0 ? (
                        <div className="py-10 text-center text-sm text-text-disabled dark:text-text-disabled-dark">
                            {loadingRecords ? "Indexing directory and website content…" : `No matches for "${query}"`}
                        </div>
                    ) : (
                        grouped.map(group => (
                            <div key={group.kind} className="flex flex-col gap-0.5">
                                <div className="px-2.5 py-1 text-[11px] font-medium text-text-disabled dark:text-text-disabled-dark">
                                    {group.label}
                                </div>
                                {group.items.map(item => {
                                    const idx = flatIndex.get(item.id) ?? 0;
                                    const isSel = idx === activeIdx;
                                    return (
                                        <button
                                            key={item.id}
                                            data-idx={idx}
                                            type="button"
                                            onClick={() => activate(item)}
                                            onMouseEnter={() => setActiveIdx(idx)}
                                            className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between gap-3 text-left transition-colors ${
                                                isSel
                                                    ? "bg-surface-accent-200 dark:bg-surface-accent-800 text-text-primary dark:text-text-primary-dark"
                                                    : "text-text-primary dark:text-text-primary-dark hover:bg-surface-100/70 dark:hover:bg-surface-accent-900"
                                            }`}
                                        >
                                            <span className="flex items-center gap-2.5 min-w-0">
                                                <span className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
                                                    isSel
                                                        ? "bg-surface-accent-50 dark:bg-surface-900 text-primary dark:text-[#e88b8b]"
                                                        : "bg-surface-100 dark:bg-surface-accent-900 text-text-disabled dark:text-text-disabled-dark"
                                                }`}>
                                                    {item.kind === "family"
                                                        ? <Users size={15} strokeWidth={1.6}/>
                                                        : item.kind === "content"
                                                            ? <FileText size={15} strokeWidth={1.6}/>
                                                            : <NavIcon path={item.url || ""} id={item.id}/>}
                                                </span>
                                                <span className="min-w-0">
                                                    <span className="block text-[13.5px] font-medium truncate leading-snug">
                                                        {item.title}
                                                    </span>
                                                    <span className="block text-xs text-text-disabled dark:text-text-disabled-dark truncate leading-snug">
                                                        {item.subtitle}
                                                    </span>
                                                </span>
                                            </span>
                                            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-accent-900 text-text-secondary dark:text-text-secondary-dark shrink-0">
                                                {item.badge}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        ))
                    )}
                </div>

                {/* Footer Hints */}
                <div className="px-3.5 py-2 border-t border-black/[0.08] dark:border-white/[0.08] bg-surface-50/70 dark:bg-surface-900/60 flex items-center justify-between text-[11px] text-text-disabled dark:text-text-disabled-dark shrink-0">
                    <span className="flex items-center gap-3">
                        <span><kbd className="font-mono">↑↓</kbd> navigate</span>
                        <span><kbd className="font-mono">↵</kbd> open</span>
                    </span>
                    <span className="font-mono cms-tabular">
                        {results.length} {results.length === 1 ? "result" : "results"}
                    </span>
                </div>
            </div>
        </div>
    );
}
