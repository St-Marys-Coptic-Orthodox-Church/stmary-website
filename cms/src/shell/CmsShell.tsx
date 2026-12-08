import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
    useAuthController,
    useModeController,
    useNavigationController,
    useSideEntityController,
} from "@firecms/core";
import type { NavigationEntry } from "@firecms/core";
import {
    Home,
    LogOut,
    Moon,
    MoreHorizontal,
    PanelLeftClose,
    PanelLeftOpen,
    Plus,
    Search,
    Sun,
    X,
} from "lucide-react";
import { COLLECTIONS } from "../directory/types";
import { NavIcon, ParishMark } from "./navIcons";
import { SearchModal } from "./SearchModal";

const ICON_16 = { size: 16, strokeWidth: 1.5, "aria-hidden": true as const };

function isDirectoryEntry(e: NavigationEntry): boolean {
    if ((e.group || "").toLowerCase() === "directory") return true;
    const p = e.path.toLowerCase();
    return p.startsWith("directory") || p === COLLECTIONS.households || p === "tasks";
}

function initialsOf(name?: string | null, email?: string | null): string {
    const src = (name || email || "SM").trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return src.slice(0, 2).toUpperCase();
}

function normalizeUrl(url: string): string {
    return url.startsWith("/") ? url : `/${url}`;
}

/**
 * High-density operational shell (Mock 3) wrapping FireCMS's NavigationRoutes and SideDialogs.
 * Desktop: 56px icon rail + 48px top bar + Cmd+K command palette.
 * Mobile (<1024px): compact top bar + fixed bottom tab bar + slide-up "More" sheet.
 */
export function CmsShell({ children }: { children: React.ReactNode }) {
    const navigation = useNavigationController();
    const auth = useAuthController();
    const modeController = useModeController();
    const sideEntity = useSideEntityController();
    const location = useLocation();
    const navigate = useNavigate();

    const [moreOpen, setMoreOpen] = useState(false);
    const [cmdkOpen, setCmdkOpen] = useState(false);
    const [expanded, setExpanded] = useState<boolean>(() => {
        try { return localStorage.getItem("cms.sidebarExpanded") === "1"; } catch { return false; }
    });

    const toggleSidebar = () => setExpanded(prev => {
        const next = !prev;
        try { localStorage.setItem("cms.sidebarExpanded", next ? "1" : "0"); } catch { /* ignore */ }
        return next;
    });

    const entries = useMemo<NavigationEntry[]>(
        () => navigation.topLevelNavigation?.navigationEntries ?? [],
        [navigation.topLevelNavigation]
    );

    const dirEntries = useMemo(() => entries.filter(isDirectoryEntry), [entries]);
    const webEntries = useMemo(() => entries.filter(e => !isDirectoryEntry(e)), [entries]);

    const householdsEntry = useMemo(
        () => entries.find(e => e.path === COLLECTIONS.households || e.id === COLLECTIONS.households),
        [entries]
    );

    const isActive = (url: string) => {
        const target = normalizeUrl(url);
        if (target === "/" || target === navigation.homeUrl) {
            return location.pathname === target;
        }
        return location.pathname === target || location.pathname.startsWith(target + "/");
    };

    const currentEntry = useMemo(
        () => entries.find(e => isActive(e.url)),
        [entries, location.pathname]
    );

    // Mobile bottom bar picks up to 4 primary destinations + "More"
    const mobileTabs = useMemo(() => {
        const picks: { id: string; label: string; url: string; path: string }[] = [];
        const consoleFamilies = dirEntries.find(e => e.path === "directory/families");
        const households = dirEntries.find(e => e.path === COLLECTIONS.households);
        const famTarget = consoleFamilies || households;
        if (famTarget) picks.push({ id: famTarget.id, label: "Families", url: famTarget.url, path: famTarget.path });

        const dashboard = dirEntries.find(e => e.path.includes("dashboard"));
        if (dashboard) {
            picks.push({ id: dashboard.id, label: "Dashboard", url: dashboard.url, path: dashboard.path });
        } else {
            picks.push({ id: "__home", label: "Home", url: navigation.homeUrl || "/", path: "dashboard" });
        }

        const visits = dirEntries.find(e => e.path.includes("visits"));
        const health = dirEntries.find(e => e.path.includes("health"));
        if (visits) picks.push({ id: visits.id, label: "Visits", url: visits.url, path: visits.path });
        else if (health) picks.push({ id: health.id, label: "Health", url: health.url, path: health.path });

        const map = dirEntries.find(e => e.path.includes("map"));
        if (map) picks.push({ id: map.id, label: "Map", url: map.url, path: map.path });
        return picks;
    }, [dirEntries, navigation.homeUrl]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setCmdkOpen(v => !v);
            } else if (e.key === "Escape") {
                setCmdkOpen(false);
                setMoreOpen(false);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const go = (url: string) => {
        navigate(normalizeUrl(url));
        setMoreOpen(false);
        setCmdkOpen(false);
    };

    const openNewFamily = () => {
        if (!householdsEntry?.collection) return;
        sideEntity.open({
            path: COLLECTIONS.households,
            collection: householdsEntry.collection,
        });
    };

    const isDark = modeController.mode === "dark";
    const toggleTheme = () => modeController.setMode(isDark ? "light" : "dark");

    const user = auth.user;
    const displayName = user?.displayName || user?.email?.split("@")[0] || "Admin";
    const email = user?.email || "";

    return (
        <div className="w-full h-screen flex bg-surface-50 dark:bg-surface-900 text-text-primary dark:text-text-primary-dark overflow-hidden">
            {/* Desktop Expandable Icon Rail (56px collapsed / 232px expanded) */}
            <aside
                className={`hidden lg:flex shrink-0 flex-col justify-between py-3 bg-surface-accent-100 dark:bg-surface-950 border-r border-black/[0.08] dark:border-white/[0.08] transition-[width] duration-150 ${
                    expanded ? "w-[232px]" : "w-14"
                }`}
            >
                <div className={`flex flex-col gap-1 w-full overflow-y-auto no-scrollbar ${expanded ? "px-2.5" : "items-center px-2"}`}>
                    {/* Brand + Expand/Collapse toggle */}
                    <div className={`flex items-center mb-2 ${expanded ? "justify-between px-1" : "flex-col gap-1.5"}`}>
                        <button
                            type="button"
                            onClick={() => go(navigation.homeUrl || "/")}
                            title="St. Mary Coptic Orthodox Church of Chicago"
                            aria-label="St. Mary Coptic Orthodox Church of Chicago"
                            className={`min-h-9 rounded-lg flex items-center text-primary dark:text-[#e88b8b] hover:bg-surface-accent-200 dark:hover:bg-surface-accent-800 transition-colors shrink-0 ${
                                expanded ? "gap-2 px-1.5 py-1 min-w-0 flex-1 text-left" : "w-9 justify-center"
                            }`}
                        >
                            <span className="shrink-0"><ParishMark size={20}/></span>
                            {expanded && (
                                <span className="text-[12.5px] leading-tight font-semibold text-text-primary dark:text-text-primary-dark">
                                    St. Mary Coptic Orthodox Church of Chicago
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={toggleSidebar}
                            title={expanded ? "Collapse sidebar" : "Expand sidebar"}
                            aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-text-disabled dark:text-text-disabled-dark hover:bg-surface-accent-200 dark:hover:bg-surface-accent-800 hover:text-text-primary dark:hover:text-text-primary-dark transition-colors shrink-0"
                        >
                            {expanded ? <PanelLeftClose {...ICON_16}/> : <PanelLeftOpen {...ICON_16}/>}
                        </button>
                    </div>

                    {/* Quick Jump Search */}
                    <button
                        type="button"
                        onClick={() => setCmdkOpen(true)}
                        title="Quick jump (⌘K)"
                        aria-label="Quick jump"
                        className={`h-9 mb-1 rounded-lg flex items-center text-text-disabled dark:text-text-disabled-dark hover:bg-surface-accent-200 dark:hover:bg-surface-accent-800 hover:text-text-primary dark:hover:text-text-primary-dark transition-colors shrink-0 ${
                            expanded
                                ? "w-full justify-between px-2.5 bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08] text-[13px]"
                                : "w-9 justify-center"
                        }`}
                    >
                        <span className="flex items-center gap-2">
                            <Search {...ICON_16}/>
                            {expanded && <span>Search</span>}
                        </span>
                        {expanded && (
                            <kbd className="font-mono text-[10px] px-1 py-0.5 rounded bg-surface-100 dark:bg-surface-accent-900">⌘K</kbd>
                        )}
                    </button>

                    {expanded && dirEntries.length > 0 && (
                        <div className="px-2 pt-2 pb-1 text-[11px] text-text-disabled dark:text-text-disabled-dark">
                            Directory
                        </div>
                    )}

                    {dirEntries.map(entry => {
                        const active = isActive(entry.url);
                        return (
                            <button
                                key={entry.id}
                                type="button"
                                onClick={() => go(entry.url)}
                                title={expanded ? undefined : entry.name}
                                aria-label={entry.name}
                                className={`h-9 rounded-lg flex items-center transition-colors shrink-0 ${
                                    expanded ? "w-full gap-2.5 px-2.5 text-[13.5px] text-left" : "w-9 justify-center"
                                } ${
                                    active
                                        ? "bg-surface-accent-200 dark:bg-surface-accent-800 text-primary dark:text-[#e88b8b] font-medium"
                                        : "text-text-secondary dark:text-text-secondary-dark hover:bg-surface-accent-200/70 dark:hover:bg-surface-accent-800/70 hover:text-text-primary dark:hover:text-text-primary-dark"
                                }`}
                            >
                                <span className={`w-4 h-4 flex items-center justify-center shrink-0 ${active ? "text-primary dark:text-[#e88b8b]" : "text-text-disabled dark:text-text-disabled-dark"}`}>
                                    <NavIcon path={entry.path} id={entry.id}/>
                                </span>
                                {expanded && <span className="truncate text-text-primary dark:text-text-primary-dark">{entry.name}</span>}
                            </button>
                        );
                    })}

                    {webEntries.length > 0 && (
                        <>
                            {expanded ? (
                                <div className="px-2 pt-3 pb-1 text-[11px] text-text-disabled dark:text-text-disabled-dark">
                                    Website
                                </div>
                            ) : (
                                <div className="w-6 my-1.5 border-t border-black/[0.08] dark:border-white/[0.08] shrink-0"/>
                            )}
                            {webEntries.map(entry => {
                                const active = isActive(entry.url);
                                return (
                                    <button
                                        key={entry.id}
                                        type="button"
                                        onClick={() => go(entry.url)}
                                        title={expanded ? undefined : entry.name}
                                        aria-label={entry.name}
                                        className={`h-9 rounded-lg flex items-center transition-colors shrink-0 ${
                                            expanded ? "w-full gap-2.5 px-2.5 text-[13.5px] text-left" : "w-9 justify-center"
                                        } ${
                                            active
                                                ? "bg-surface-accent-200 dark:bg-surface-accent-800 text-primary dark:text-[#e88b8b] font-medium"
                                                : "text-text-secondary dark:text-text-secondary-dark hover:bg-surface-accent-200/70 dark:hover:bg-surface-accent-800/70 hover:text-text-primary dark:hover:text-text-primary-dark"
                                        }`}
                                    >
                                        <span className={`w-4 h-4 flex items-center justify-center shrink-0 ${active ? "text-primary dark:text-[#e88b8b]" : "text-text-disabled dark:text-text-disabled-dark"}`}>
                                            <NavIcon path={entry.path} id={entry.id}/>
                                        </span>
                                        {expanded && <span className="truncate text-text-primary dark:text-text-primary-dark">{entry.name}</span>}
                                    </button>
                                );
                            })}
                        </>
                    )}
                </div>

                {/* Rail Footer */}
                {expanded ? (
                    <div className="pt-2.5 px-3 border-t border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-2 w-full">
                        <div className="flex items-center gap-2 min-w-0">
                            <div className="w-8 h-8 rounded-md bg-surface-accent-200 dark:bg-surface-accent-800 border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center font-mono text-[11px] font-medium text-text-secondary dark:text-text-secondary-dark shrink-0">
                                {initialsOf(displayName, email)}
                            </div>
                            <div className="min-w-0">
                                <div className="text-[12.5px] font-medium leading-tight truncate">{displayName}</div>
                                <div className="text-[11px] text-text-disabled dark:text-text-disabled-dark truncate">{email}</div>
                            </div>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                            <button
                                type="button"
                                onClick={toggleTheme}
                                title={isDark ? "Switch to light mode" : "Switch to dark mode"}
                                aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-text-disabled dark:text-text-disabled-dark hover:bg-surface-accent-200 dark:hover:bg-surface-accent-800 hover:text-text-primary dark:hover:text-text-primary-dark transition-colors"
                            >
                                {isDark ? <Sun {...ICON_16}/> : <Moon {...ICON_16}/>}
                            </button>
                            <button
                                type="button"
                                onClick={() => auth.signOut()}
                                title="Sign out"
                                aria-label="Sign out"
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-text-disabled dark:text-text-disabled-dark hover:bg-surface-accent-200 dark:hover:bg-surface-accent-800 hover:text-text-primary dark:hover:text-text-primary-dark transition-colors"
                            >
                                <LogOut {...ICON_16}/>
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col items-center gap-1.5 pt-2 border-t border-black/[0.08] dark:border-white/[0.08] w-full px-2">
                        <button
                            type="button"
                            onClick={toggleTheme}
                            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
                            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                            className="w-9 h-9 rounded-lg flex items-center justify-center text-text-disabled dark:text-text-disabled-dark hover:bg-surface-accent-200 dark:hover:bg-surface-accent-800 hover:text-text-primary dark:hover:text-text-primary-dark transition-colors"
                        >
                            {isDark ? <Sun {...ICON_16}/> : <Moon {...ICON_16}/>}
                        </button>
                        <button
                            type="button"
                            onClick={() => auth.signOut()}
                            title={`Sign out (${email || displayName})`}
                            aria-label="Sign out"
                            className="w-9 h-9 rounded-lg flex items-center justify-center text-text-disabled dark:text-text-disabled-dark hover:bg-surface-accent-200 dark:hover:bg-surface-accent-800 hover:text-text-primary dark:hover:text-text-primary-dark transition-colors"
                        >
                            <LogOut {...ICON_16}/>
                        </button>
                        <div
                            title={`${displayName}${email ? ` (${email})` : ""}`}
                            className="w-8 h-8 rounded-md bg-surface-accent-200 dark:bg-surface-accent-800 border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center font-mono text-[11px] font-medium text-text-secondary dark:text-text-secondary-dark"
                        >
                            {initialsOf(displayName, email)}
                        </div>
                    </div>
                )}
            </aside>

            {/* Main Column */}
            <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
                {/* Compact Operational Top Bar */}
                <header className="h-12 px-4 lg:px-5 border-b border-black/[0.08] dark:border-white/[0.08] bg-surface-accent-50 dark:bg-surface-800 flex items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <button
                            type="button"
                            onClick={() => go(navigation.homeUrl || "/")}
                            className="lg:hidden w-7 h-7 flex items-center justify-center text-primary dark:text-[#e88b8b] shrink-0"
                            aria-label="Home"
                        >
                            <ParishMark size={18}/>
                        </button>
                        <span className="text-[15px] font-semibold tracking-[-0.01em] truncate">
                            {currentEntry?.name || "St. Mary Coptic Orthodox Church of Chicago"}
                        </span>
                        {currentEntry?.group && (
                            <span className="hidden sm:inline-flex items-center h-5 px-2 rounded bg-surface-100 dark:bg-surface-accent-900 text-[11px] text-text-disabled dark:text-text-disabled-dark">
                                {currentEntry.group}
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => setCmdkOpen(true)}
                            className="hidden sm:inline-flex items-center justify-between gap-4 h-8 min-w-[220px] px-2.5 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.11] dark:border-white/[0.12] hover:border-black/[0.22] dark:hover:border-white/[0.22] text-xs text-text-secondary dark:text-text-secondary-dark transition-colors"
                        >
                            <span className="inline-flex items-center gap-2 truncate">
                                <Search size={14} strokeWidth={1.6} className="text-text-disabled dark:text-text-disabled-dark shrink-0"/>
                                <span className="truncate">Search families, content…</span>
                            </span>
                            <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-accent-800 border border-black/[0.08] dark:border-white/[0.08] text-text-disabled dark:text-text-disabled-dark shrink-0">⌘K</kbd>
                        </button>
                        <button
                            type="button"
                            onClick={() => setCmdkOpen(true)}
                            aria-label="Search"
                            className="sm:hidden w-8 h-8 rounded-md bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center text-text-secondary dark:text-text-secondary-dark"
                        >
                            <Search size={15} strokeWidth={1.5}/>
                        </button>
                        <button
                            type="button"
                            onClick={toggleTheme}
                            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                            className="lg:hidden w-8 h-8 rounded-md bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center text-text-secondary dark:text-text-secondary-dark"
                        >
                            {isDark ? <Sun size={15} strokeWidth={1.5}/> : <Moon size={15} strokeWidth={1.5}/>}
                        </button>
                        {householdsEntry && (
                            <button
                                type="button"
                                onClick={openNewFamily}
                                className="h-8 px-3 rounded-md bg-primary hover:bg-primary-light active:scale-[0.98] text-white text-[13px] font-medium inline-flex items-center gap-1.5 transition-all"
                            >
                                <Plus size={15} strokeWidth={1.75}/>
                                <span className="hidden sm:inline">Add family</span>
                                <span className="sm:hidden">New</span>
                            </button>
                        )}
                    </div>
                </header>

                {/* Main Content (FireCMS NavigationRoutes + SideDialogs) */}
                <main className="flex-1 min-h-0 overflow-auto pb-16 lg:pb-0 relative">
                    {children}
                </main>
            </div>

            {/* Mobile Bottom Tab Bar (z-10 so FireCMS SideDialogs at z-20 sit cleanly above it) */}
            <nav
                aria-label="Primary navigation"
                className="lg:hidden fixed bottom-0 inset-x-0 z-10 h-16 pb-[env(safe-area-inset-bottom)] bg-surface-accent-100/95 dark:bg-surface-950/95 backdrop-blur border-t border-black/[0.08] dark:border-white/[0.08] grid grid-cols-5 px-2"
            >
                {mobileTabs.map(t => {
                    const active = isActive(t.url);
                    return (
                        <button
                            key={t.id}
                            type="button"
                            onClick={() => go(t.url)}
                            className={`flex flex-col items-center justify-center gap-1 text-[11px] transition-colors ${
                                active
                                    ? "text-primary dark:text-[#e88b8b] font-medium"
                                    : "text-text-disabled dark:text-text-disabled-dark"
                            }`}
                        >
                            {t.id === "__home" ? <Home {...ICON_16}/> : <NavIcon path={t.path} id={t.id}/>}
                            <span>{t.label}</span>
                        </button>
                    );
                })}
                <button
                    type="button"
                    onClick={() => setMoreOpen(true)}
                    className={`flex flex-col items-center justify-center gap-1 text-[11px] transition-colors ${
                        moreOpen
                            ? "text-primary dark:text-[#e88b8b] font-medium"
                            : "text-text-disabled dark:text-text-disabled-dark"
                    }`}
                >
                    <MoreHorizontal {...ICON_16}/>
                    <span>More</span>
                </button>
            </nav>

            {/* Mobile "More" Bottom Sheet */}
            {moreOpen && (
                <div className="lg:hidden fixed inset-0 z-40">
                    <div
                        className="absolute inset-0 bg-black/50"
                        onClick={() => setMoreOpen(false)}
                    />
                    <div className="cms-sheet-up absolute bottom-0 inset-x-0 max-h-[82vh] overflow-y-auto rounded-t-2xl bg-surface-accent-50 dark:bg-surface-800 border-t border-black/[0.12] dark:border-white/[0.12] px-5 pt-3 pb-8 shadow-2xl">
                        <div className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto mb-4"/>
                        <div className="flex items-center justify-between mb-4">
                            <span className="text-base font-semibold">All sections</span>
                            <button
                                type="button"
                                onClick={() => setMoreOpen(false)}
                                aria-label="Close"
                                className="w-9 h-9 rounded-md flex items-center justify-center text-text-secondary dark:text-text-secondary-dark"
                            >
                                <X {...ICON_16}/>
                            </button>
                        </div>

                        {dirEntries.length > 0 && (
                            <div className="mb-5">
                                <div className="text-xs text-text-disabled dark:text-text-disabled-dark mb-2">Directory</div>
                                <div className="grid grid-cols-2 gap-2">
                                    {dirEntries.map(e => (
                                        <button
                                            key={e.id}
                                            type="button"
                                            onClick={() => go(e.url)}
                                            className="min-h-11 px-3 py-2 rounded-md bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.06] dark:border-white/[0.08] flex items-center gap-2 text-sm text-left"
                                        >
                                            <span className="text-text-disabled dark:text-text-disabled-dark shrink-0">
                                                <NavIcon path={e.path} id={e.id}/>
                                            </span>
                                            <span className="truncate">{e.name}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {webEntries.length > 0 && (
                            <div className="mb-5">
                                <div className="text-xs text-text-disabled dark:text-text-disabled-dark mb-2">Website</div>
                                <div className="grid grid-cols-2 gap-2">
                                    {webEntries.map(e => (
                                        <button
                                            key={e.id}
                                            type="button"
                                            onClick={() => go(e.url)}
                                            className="min-h-11 px-3 py-2 rounded-md bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.06] dark:border-white/[0.08] flex items-center gap-2 text-sm text-left"
                                        >
                                            <span className="text-text-disabled dark:text-text-disabled-dark shrink-0">
                                                <NavIcon path={e.path} id={e.id}/>
                                            </span>
                                            <span className="truncate">{e.name}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="pt-4 border-t border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3">
                            <div className="text-xs text-text-secondary dark:text-text-secondary-dark truncate">
                                Signed in as {email || displayName}
                            </div>
                            <button
                                type="button"
                                onClick={() => auth.signOut()}
                                className="min-h-10 px-3 rounded-md bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                            >
                                <LogOut {...ICON_16}/> Sign out
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Global Cmd+K Broad Search Modal */}
            <SearchModal open={cmdkOpen} onClose={() => setCmdkOpen(false)} entries={entries}/>
        </div>
    );
}
