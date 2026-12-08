import React, { useEffect, useMemo, useRef, useState } from "react";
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
    Plus,
    Search,
    Sun,
    X,
} from "lucide-react";
import { COLLECTIONS } from "../directory/types";
import { NavIcon, ParishMark } from "./navIcons";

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
 * Custom responsive shell wrapping FireCMS's NavigationRoutes and SideDialogs.
 * Desktop: 248px warm-neutral sidebar + 60px top bar + Cmd+K command palette.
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
    const [cmdkQuery, setCmdkQuery] = useState("");
    const [cmdkIndex, setCmdkIndex] = useState(0);
    const cmdkInputRef = useRef<HTMLInputElement>(null);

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
        const dashboard = dirEntries.find(e => e.path.includes("dashboard"));
        if (dashboard) {
            picks.push({ id: dashboard.id, label: "Home", url: dashboard.url, path: dashboard.path });
        } else {
            picks.push({ id: "__home", label: "Home", url: navigation.homeUrl || "/", path: "dashboard" });
        }
        const families = dirEntries.find(e => e.path === COLLECTIONS.households);
        if (families) picks.push({ id: families.id, label: "Families", url: families.url, path: families.path });
        const visits = dirEntries.find(e => e.path.includes("visits"));
        const health = dirEntries.find(e => e.path.includes("health"));
        if (visits) picks.push({ id: visits.id, label: "Visits", url: visits.url, path: visits.path });
        else if (health) picks.push({ id: health.id, label: "Health", url: health.url, path: health.path });
        const map = dirEntries.find(e => e.path.includes("map"));
        if (map) picks.push({ id: map.id, label: "Map", url: map.url, path: map.path });
        return picks;
    }, [dirEntries, navigation.homeUrl]);

    const filteredCmdk = useMemo(() => {
        const q = cmdkQuery.trim().toLowerCase();
        if (!q) return entries;
        return entries.filter(e =>
            e.name.toLowerCase().includes(q) ||
            (e.description || "").toLowerCase().includes(q) ||
            (e.group || "").toLowerCase().includes(q)
        );
    }, [entries, cmdkQuery]);

    useEffect(() => {
        setCmdkIndex(0);
    }, [cmdkQuery, cmdkOpen]);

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

    useEffect(() => {
        if (cmdkOpen) {
            setCmdkQuery("");
            setTimeout(() => cmdkInputRef.current?.focus(), 16);
        }
    }, [cmdkOpen]);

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
            {/* Desktop Sidebar */}
            <aside className="hidden lg:flex w-[248px] shrink-0 flex-col justify-between bg-surface-accent-100 dark:bg-surface-950 border-r border-black/[0.08] dark:border-white/[0.08]">
                <div className="p-3 flex flex-col overflow-y-auto no-scrollbar">
                    {/* Brand */}
                    <button
                        type="button"
                        onClick={() => go(navigation.homeUrl || "/")}
                        className="flex items-center gap-2.5 px-2 pt-1 pb-4 text-left group"
                    >
                        <span className="w-6 h-6 flex items-center justify-center text-primary dark:text-[#e08282] shrink-0">
                            <ParishMark size={20}/>
                        </span>
                        <span className="min-w-0">
                            <span className="block text-[15px] font-semibold leading-tight tracking-[-0.01em] truncate">
                                St. Mary Parish
                            </span>
                            <span className="block text-xs text-text-disabled dark:text-text-disabled-dark truncate">
                                Directory &amp; Website
                            </span>
                        </span>
                    </button>

                    {/* Cmd+K Search Trigger */}
                    <button
                        type="button"
                        onClick={() => setCmdkOpen(true)}
                        className="h-9 px-2.5 rounded-lg bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08] hover:border-black/[0.16] dark:hover:border-white/[0.15] text-text-disabled dark:text-text-disabled-dark text-[13px] flex items-center justify-between transition-colors"
                    >
                        <span className="flex items-center gap-2">
                            <Search {...ICON_16}/>
                            <span>Search</span>
                        </span>
                        <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-accent-800 border border-black/[0.08] dark:border-white/[0.08]">
                            ⌘K
                        </kbd>
                    </button>

                    {/* Directory Navigation */}
                    {dirEntries.length > 0 && (
                        <div className="mt-6">
                            <div className="px-2 mb-2 text-xs text-text-disabled dark:text-text-disabled-dark">
                                Directory
                            </div>
                            <nav className="flex flex-col gap-0.5" aria-label="Directory">
                                {dirEntries.map(entry => {
                                    const active = isActive(entry.url);
                                    return (
                                        <button
                                            key={entry.id}
                                            type="button"
                                            onClick={() => go(entry.url)}
                                            className={`h-9 px-2 rounded-lg flex items-center gap-2.5 text-sm text-left transition-colors ${
                                                active
                                                    ? "bg-surface-100 dark:bg-surface-accent-800 text-text-primary dark:text-text-primary-dark font-medium dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                                                    : "text-text-secondary dark:text-text-secondary-dark hover:bg-surface-100/70 dark:hover:bg-surface-accent-800/70 hover:text-text-primary dark:hover:text-text-primary-dark"
                                            }`}
                                        >
                                            <span className={`w-4 h-4 flex items-center justify-center shrink-0 ${
                                                active ? "text-primary dark:text-[#e08282]" : "text-text-disabled dark:text-text-disabled-dark"
                                            }`}>
                                                <NavIcon path={entry.path} id={entry.id}/>
                                            </span>
                                            <span className="truncate">{entry.name}</span>
                                        </button>
                                    );
                                })}
                            </nav>
                        </div>
                    )}

                    {/* Website Navigation */}
                    {webEntries.length > 0 && (
                        <div className="mt-6">
                            <div className="px-2 mb-2 text-xs text-text-disabled dark:text-text-disabled-dark">
                                Website
                            </div>
                            <nav className="flex flex-col gap-0.5" aria-label="Website">
                                {webEntries.map(entry => {
                                    const active = isActive(entry.url);
                                    return (
                                        <button
                                            key={entry.id}
                                            type="button"
                                            onClick={() => go(entry.url)}
                                            className={`h-9 px-2 rounded-lg flex items-center gap-2.5 text-sm text-left transition-colors ${
                                                active
                                                    ? "bg-surface-100 dark:bg-surface-accent-800 text-text-primary dark:text-text-primary-dark font-medium dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                                                    : "text-text-secondary dark:text-text-secondary-dark hover:bg-surface-100/70 dark:hover:bg-surface-accent-800/70 hover:text-text-primary dark:hover:text-text-primary-dark"
                                            }`}
                                        >
                                            <span className={`w-4 h-4 flex items-center justify-center shrink-0 ${
                                                active ? "text-primary dark:text-[#e08282]" : "text-text-disabled dark:text-text-disabled-dark"
                                            }`}>
                                                <NavIcon path={entry.path} id={entry.id}/>
                                            </span>
                                            <span className="truncate">{entry.name}</span>
                                        </button>
                                    );
                                })}
                            </nav>
                        </div>
                    )}
                </div>

                {/* User Footer */}
                <div className="p-3 border-t border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-surface-100 dark:bg-surface-accent-800 border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center text-xs font-medium text-text-secondary dark:text-text-secondary-dark shrink-0">
                            {initialsOf(displayName, email)}
                        </div>
                        <div className="min-w-0">
                            <div className="text-[13px] font-medium leading-tight truncate">{displayName}</div>
                            <div className="text-xs text-text-disabled dark:text-text-disabled-dark truncate">{email}</div>
                        </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={toggleTheme}
                            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
                            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-text-disabled dark:text-text-disabled-dark hover:bg-surface-100 dark:hover:bg-surface-accent-800 hover:text-text-primary dark:hover:text-text-primary-dark transition-colors"
                        >
                            {isDark ? <Sun {...ICON_16}/> : <Moon {...ICON_16}/>}
                        </button>
                        <button
                            type="button"
                            onClick={() => auth.signOut()}
                            title="Sign out"
                            aria-label="Sign out"
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-text-disabled dark:text-text-disabled-dark hover:bg-surface-100 dark:hover:bg-surface-accent-800 hover:text-text-primary dark:hover:text-text-primary-dark transition-colors"
                        >
                            <LogOut {...ICON_16}/>
                        </button>
                    </div>
                </div>
            </aside>

            {/* Main Column */}
            <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
                {/* Top Header */}
                <header className="h-14 lg:h-[60px] px-4 lg:px-7 border-b border-black/[0.08] dark:border-white/[0.08] bg-surface-50 dark:bg-surface-900 flex items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <button
                            type="button"
                            onClick={() => go(navigation.homeUrl || "/")}
                            className="lg:hidden w-7 h-7 flex items-center justify-center text-primary dark:text-[#e08282] shrink-0"
                            aria-label="Home"
                        >
                            <ParishMark size={18}/>
                        </button>
                        <span className="font-headers text-[22px] lg:text-[26px] font-normal leading-tight tracking-[-0.01em] truncate">
                            {currentEntry?.name || "St. Mary Parish"}
                        </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => setCmdkOpen(true)}
                            aria-label="Search"
                            className="lg:hidden w-9 h-9 rounded-lg bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center text-text-secondary dark:text-text-secondary-dark"
                        >
                            <Search {...ICON_16}/>
                        </button>
                        <button
                            type="button"
                            onClick={toggleTheme}
                            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                            className="lg:hidden w-9 h-9 rounded-lg bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center text-text-secondary dark:text-text-secondary-dark"
                        >
                            {isDark ? <Sun {...ICON_16}/> : <Moon {...ICON_16}/>}
                        </button>
                        {householdsEntry && (
                            <button
                                type="button"
                                onClick={openNewFamily}
                                className="h-9 px-3 lg:px-4 rounded-lg bg-primary hover:bg-primary-light active:scale-[0.98] text-[#fdfbf7] text-sm font-medium inline-flex items-center gap-1.5 transition-all dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                            >
                                <Plus {...ICON_16}/>
                                <span className="hidden sm:inline">Add family</span>
                                <span className="sm:hidden">Add</span>
                            </button>
                        )}
                    </div>
                </header>

                {/* Main Content (FireCMS NavigationRoutes + SideDialogs) */}
                <main className="flex-1 min-h-0 overflow-auto pb-20 lg:pb-0 relative">
                    {children}
                </main>
            </div>

            {/* Mobile Bottom Tab Bar */}
            <nav
                aria-label="Primary navigation"
                className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 pb-[env(safe-area-inset-bottom)] bg-surface-accent-100/95 dark:bg-surface-950/95 backdrop-blur border-t border-black/[0.08] dark:border-white/[0.08] grid grid-cols-5 px-2"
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
                                    ? "text-primary dark:text-[#e08282] font-medium"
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
                            ? "text-primary dark:text-[#e08282] font-medium"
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
                            <span className="font-headers text-lg">All sections</span>
                            <button
                                type="button"
                                onClick={() => setMoreOpen(false)}
                                aria-label="Close"
                                className="w-9 h-9 rounded-lg flex items-center justify-center text-text-secondary dark:text-text-secondary-dark"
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
                                            className="min-h-11 px-3 py-2 rounded-lg bg-surface-100 dark:bg-surface-accent-800 border border-black/[0.06] dark:border-white/[0.08] flex items-center gap-2 text-sm text-left"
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
                                            className="min-h-11 px-3 py-2 rounded-lg bg-surface-100 dark:bg-surface-accent-800 border border-black/[0.06] dark:border-white/[0.08] flex items-center gap-2 text-sm text-left"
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
                                className="min-h-10 px-3 rounded-lg bg-surface-100 dark:bg-surface-accent-800 border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                            >
                                <LogOut {...ICON_16}/> Sign out
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Global Cmd+K Command Palette */}
            {cmdkOpen && (
                <div
                    className="fixed inset-0 z-50 bg-black/55 flex items-start justify-center pt-[12vh] px-4"
                    onClick={() => setCmdkOpen(false)}
                >
                    <div
                        className="cms-sheet-up w-full max-w-lg rounded-xl bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.12] dark:border-white/[0.14] shadow-2xl overflow-hidden"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="h-12 px-4 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2.5">
                            <span className="text-text-disabled dark:text-text-disabled-dark">
                                <Search {...ICON_16}/>
                            </span>
                            <input
                                ref={cmdkInputRef}
                                value={cmdkQuery}
                                onChange={e => setCmdkQuery(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === "ArrowDown") {
                                        e.preventDefault();
                                        setCmdkIndex(i => Math.min(filteredCmdk.length - 1, i + 1));
                                    } else if (e.key === "ArrowUp") {
                                        e.preventDefault();
                                        setCmdkIndex(i => Math.max(0, i - 1));
                                    } else if (e.key === "Enter" && filteredCmdk[cmdkIndex]) {
                                        e.preventDefault();
                                        go(filteredCmdk[cmdkIndex].url);
                                    }
                                }}
                                placeholder="Jump to a section or collection"
                                className="flex-1 bg-transparent text-sm outline-none placeholder:text-text-disabled dark:placeholder:text-text-disabled-dark"
                            />
                            <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-accent-800 text-text-disabled dark:text-text-disabled-dark">
                                ESC
                            </kbd>
                        </div>
                        <div className="max-h-80 overflow-y-auto p-2 flex flex-col gap-0.5">
                            {filteredCmdk.length === 0 ? (
                                <div className="py-6 text-center text-sm text-text-disabled dark:text-text-disabled-dark">
                                    No matching sections
                                </div>
                            ) : (
                                filteredCmdk.map((entry, idx) => (
                                    <button
                                        key={entry.id}
                                        type="button"
                                        onClick={() => go(entry.url)}
                                        onMouseEnter={() => setCmdkIndex(idx)}
                                        className={`h-10 px-3 rounded-lg flex items-center justify-between gap-3 text-sm text-left transition-colors ${
                                            idx === cmdkIndex
                                                ? "bg-surface-100 dark:bg-surface-accent-800 text-text-primary dark:text-text-primary-dark"
                                                : "text-text-secondary dark:text-text-secondary-dark"
                                        }`}
                                    >
                                        <span className="flex items-center gap-2.5 min-w-0">
                                            <span className="text-text-disabled dark:text-text-disabled-dark shrink-0">
                                                <NavIcon path={entry.path} id={entry.id}/>
                                            </span>
                                            <span className="truncate font-medium">{entry.name}</span>
                                        </span>
                                        {entry.group && (
                                            <span className="text-xs text-text-disabled dark:text-text-disabled-dark shrink-0">
                                                {entry.group}
                                            </span>
                                        )}
                                    </button>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
