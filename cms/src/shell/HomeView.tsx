import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useNavigationController } from "@firecms/core";
import type { NavigationEntry } from "@firecms/core";
import { COLLECTIONS } from "../directory/types";
import { NavIcon } from "./navIcons";

function isDirectoryEntry(e: NavigationEntry): boolean {
    if ((e.group || "").toLowerCase() === "directory") return true;
    const p = e.path.toLowerCase();
    return p.startsWith("directory") || p === COLLECTIONS.households || p === "tasks";
}

function normalizeUrl(url: string): string {
    return url.startsWith("/") ? url : `/${url}`;
}

/**
 * Clean home page replacing FireCMS's default card grid.
 * Respects role-based navigation entries from NavigationController.
 */
export function HomeView() {
    const navigation = useNavigationController();
    const navigate = useNavigate();

    const entries = navigation.topLevelNavigation?.navigationEntries ?? [];
    const dirEntries = useMemo(() => entries.filter(isDirectoryEntry), [entries]);
    const webEntries = useMemo(() => entries.filter(e => !isDirectoryEntry(e)), [entries]);

    const renderGrid = (title: string, items: NavigationEntry[]) => (
        <section className="flex flex-col gap-3">
            <h2 className="text-xs font-normal text-text-disabled dark:text-text-disabled-dark">
                {title}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {items.map(entry => (
                    <button
                        key={entry.id}
                        type="button"
                        onClick={() => navigate(normalizeUrl(entry.url))}
                        className="p-4 rounded-xl bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08] hover:border-black/[0.18] dark:hover:border-white/[0.16] text-left flex flex-col justify-between gap-4 transition-colors shadow-[0_1px_2px_rgba(31,27,22,0.04)] dark:shadow-none"
                    >
                        <div className="w-8 h-8 rounded-lg bg-surface-100 dark:bg-surface-accent-800 flex items-center justify-center text-text-secondary dark:text-text-secondary-dark">
                            <NavIcon path={entry.path} id={entry.id}/>
                        </div>
                        <div>
                            <div className="text-sm font-medium text-text-primary dark:text-text-primary-dark">
                                {entry.name}
                            </div>
                            {entry.description && (
                                <div className="text-[13px] text-text-disabled dark:text-text-disabled-dark mt-1 line-clamp-2">
                                    {entry.description}
                                </div>
                            )}
                        </div>
                    </button>
                ))}
            </div>
        </section>
    );

    return (
        <div className="w-full max-w-6xl mx-auto p-4 md:p-7 flex flex-col gap-8">
            {entries.length > 0 && (
                <p className="text-sm text-text-secondary dark:text-text-secondary-dark">Choose a section to open it.</p>
            )}
            {dirEntries.length > 0 && renderGrid("Directory", dirEntries)}
            {webEntries.length > 0 && renderGrid("Website content", webEntries)}
        </div>
    );
}
