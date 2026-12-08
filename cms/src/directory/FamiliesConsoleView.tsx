/**
 * Master-detail Families console (Mock 3) with List/Cards toggle,
 * inline household field editing, pastoral visit logging, and one-click
 * handoff to the full FireCMS entity editor.
 */
import React, { useEffect, useMemo, useState } from "react";
import { useNavigationController, useSideEntityController } from "@firecms/core";
import {
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    FileText,
    Heart,
    LayoutGrid,
    List,
    Phone,
    Plus,
    Route,
    SquareArrowOutUpRight,
    Users,
} from "lucide-react";
import { COLLECTIONS, VISIT_TYPES, type Household, type VisitType } from "./types";
import { addr, famName, headOf, isoDay, live, PARISHES, parishMatch } from "./people";
import { patchHousehold, useLive, useMe } from "./tools/data";
import { useRun } from "./tools/ui";
import { logVisit } from "./pastoralData";

type ViewMode = "list" | "cards";
type DetailTab = "edit" | "visits" | "summary";

function searchText(h: Household): string {
    const people = (h.people || [])
        .map(p => [p.first, p.last, p.nickname, p.copticName, p.phone, p.email].filter(Boolean).join(" "))
        .join(" ");
    return `${famName(h)} ${addr(h)} ${people}`.toLowerCase();
}

function primaryPhone(h: Household): string {
    const head = headOf(h);
    if (head.phone) return head.phone;
    const any = (h.people || []).find(p => live(p) && p.phone);
    return any?.phone || "";
}

function primaryEmail(h: Household): string {
    const head = headOf(h);
    if (head.email) return head.email;
    const any = (h.people || []).find(p => live(p) && p.email);
    return any?.email || "";
}

function householdParish(h: Household): string {
    const p = (h.people || []).find(x => live(x) && x.parish)?.parish;
    if (!p) return "Unset";
    return PARISHES.find(([k]) => k === p)?.[1] || p;
}

export function FamiliesConsoleView({ clergy }: { clergy: boolean }) {
    const households = useLive<Household>(COLLECTIONS.households);
    const me = useMe();
    const run = useRun();
    const navigation = useNavigationController();
    const sideEntity = useSideEntityController();

    const [viewMode, setViewMode] = useState<ViewMode>("cards");
    const [detailTab, setDetailTab] = useState<DetailTab>("edit");
    const [query, setQuery] = useState("");
    const [parish, setParish] = useState("");
    const [selectedId, setSelectedId] = useState<string>("");
    const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
    const [sectionPickerOpen, setSectionPickerOpen] = useState(false);

    // Inline address form state
    const [street, setStreet] = useState("");
    const [city, setCity] = useState("");
    const [stateCode, setStateCode] = useState("");
    const [zip, setZip] = useState("");
    const [dirty, setDirty] = useState(false);

    // Inline visit form state (clergy/admin)
    const [visitDate, setVisitDate] = useState(isoDay());
    const [visitType, setVisitType] = useState<VisitType>("Home visit");
    const [visitNotes, setVisitNotes] = useState("");
    const [followUpDate, setFollowUpDate] = useState("");

    const activeHouseholds = useMemo(
        () => households.docs
            .filter(h => !h.archived)
            .sort((a, b) => famName(a).localeCompare(famName(b))),
        [households.docs]
    );

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return activeHouseholds.filter(h => {
            if (parish && !(h.people || []).some(p => live(p) && parishMatch(p, parish))) return false;
            if (q && !searchText(h).includes(q)) return false;
            return true;
        });
    }, [activeHouseholds, query, parish]);

    const selected = useMemo(
        () => filtered.find(h => h.id === selectedId) || activeHouseholds.find(h => h.id === selectedId) || filtered[0] || null,
        [filtered, activeHouseholds, selectedId]
    );

    useEffect(() => {
        if (!selected) return;
        setStreet(selected.street || "");
        setCity(selected.city || "");
        setStateCode(selected.state || "");
        setZip(selected.zip || "");
        setDirty(false);
    }, [selected?.id, selected?.street, selected?.city, selected?.state, selected?.zip]);

    const householdsCollection = useMemo(
        () => navigation.getCollection(COLLECTIONS.households),
        [navigation]
    );

    const openInFireCMS = (entityId?: string) => {
        if (!householdsCollection) return;
        sideEntity.open({
            path: COLLECTIONS.households,
            entityId,
            collection: householdsCollection,
        });
    };

    const saveAddress = () => {
        if (!selected) return;
        run(async () => {
            await patchHousehold(selected.id, me.email, () => ({
                street: street.trim(),
                city: city.trim(),
                state: stateCode.trim(),
                zip: zip.trim(),
            }));
            setDirty(false);
        }, `Saved ${famName(selected)} family`);
    };

    const submitVisit = () => {
        if (!selected) return;
        const head = headOf(selected);
        run(async () => {
            await logVisit({
                householdId: selected.id,
                personId: head.id || "",
                type: visitType,
                date: visitDate || isoDay(),
                notes: visitNotes,
                followUpDate: followUpDate || undefined,
            }, me.email);
            setVisitNotes("");
            setFollowUpDate("");
        }, `Visit logged for ${famName(selected)} family`);
    };

    const phone = selected ? primaryPhone(selected) : "";
    const email = selected ? primaryEmail(selected) : "";
    const livingMembers = selected ? (selected.people || []).filter(live) : [];

    const sections = useMemo(() => {
        const list: { id: DetailTab; label: string; sub: string; icon: React.ReactNode }[] = [
            {
                id: "edit",
                label: "Family & address",
                sub: `${livingMembers.length} ${livingMembers.length === 1 ? "member" : "members"} · ${selected?.city || selected?.zip || "No town"}`,
                icon: <Users size={15} strokeWidth={1.6}/>,
            },
        ];
        if (clergy) {
            list.push({
                id: "visits",
                label: "Pastoral visits",
                sub: "Log home, phone, or hospital visit",
                icon: <Heart size={15} strokeWidth={1.6}/>,
            });
        }
        list.push({
            id: "summary",
            label: "Summary",
            sub: `${phone || "No phone"} · ${selected ? householdParish(selected) : ""}`,
            icon: <FileText size={15} strokeWidth={1.6}/>,
        });
        return list;
    }, [clergy, livingMembers.length, selected, phone]);

    const currentSectionIndex = Math.max(0, sections.findIndex(s => s.id === detailTab));
    const currentSection = sections[currentSectionIndex] || sections[0];
    const stepSection = (delta: number) => {
        const next = sections[currentSectionIndex + delta];
        if (next) {
            setDetailTab(next.id);
            setSectionPickerOpen(false);
        }
    };

    return (
        <div className="w-full h-full flex overflow-hidden relative bg-surface-50 dark:bg-surface-900">
            {/* Master List Column */}
            <div className="w-full lg:w-[356px] shrink-0 h-full flex flex-col border-r border-black/[0.08] dark:border-white/[0.08] bg-surface-accent-50 dark:bg-surface-800">
                <div className="p-3 border-b border-black/[0.08] dark:border-white/[0.08] flex flex-col gap-2 shrink-0">
                    <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[13.5px]">
                            Families{" "}
                            <span className="font-mono font-normal text-xs text-text-disabled dark:text-text-disabled-dark cms-tabular">
                                {households.loading ? "…" : filtered.length}
                            </span>
                        </span>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => setViewMode("list")}
                                title="Compact list"
                                aria-label="Compact list"
                                className={`w-7 h-7 rounded-md border flex items-center justify-center transition-colors ${
                                    viewMode === "list"
                                        ? "bg-surface-accent-200 dark:bg-surface-accent-800 border-black/[0.16] dark:border-white/[0.16] text-text-primary dark:text-text-primary-dark"
                                        : "bg-surface-100 dark:bg-surface-accent-900 border-black/[0.08] dark:border-white/[0.08] text-text-disabled dark:text-text-disabled-dark"
                                }`}
                            >
                                <List size={14} strokeWidth={1.6}/>
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode("cards")}
                                title="Card view"
                                aria-label="Card view"
                                className={`w-7 h-7 rounded-md border flex items-center justify-center transition-colors ${
                                    viewMode === "cards"
                                        ? "bg-surface-accent-200 dark:bg-surface-accent-800 border-black/[0.16] dark:border-white/[0.16] text-text-primary dark:text-text-primary-dark"
                                        : "bg-surface-100 dark:bg-surface-accent-900 border-black/[0.08] dark:border-white/[0.08] text-text-disabled dark:text-text-disabled-dark"
                                }`}
                            >
                                <LayoutGrid size={14} strokeWidth={1.6}/>
                            </button>
                            <button
                                type="button"
                                onClick={() => openInFireCMS()}
                                className="h-7 px-2.5 rounded-md bg-primary hover:bg-primary-light text-white text-xs font-medium inline-flex items-center gap-1"
                            >
                                <Plus size={13} strokeWidth={1.75}/> New
                            </button>
                        </div>
                    </div>

                    <div className="flex gap-1.5">
                        <input
                            value={query}
                            onChange={e => setQuery(e.target.value)}
                            placeholder="Filter name, person, town, phone"
                            className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.12] dark:border-white/[0.12] focus:border-primary text-[13px] outline-none"
                        />
                        <select
                            value={parish}
                            onChange={e => setParish(e.target.value)}
                            aria-label="Sunday church"
                            className="h-8 px-2 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.12] dark:border-white/[0.12] text-xs outline-none"
                        >
                            <option value="">All</option>
                            {PARISHES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                            <option value="unset">Unset</option>
                        </select>
                    </div>
                </div>

                {/* List or Cards Body */}
                <div className={`flex-1 overflow-y-auto ${viewMode === "cards" ? "p-2.5 flex flex-col gap-2" : ""}`}>
                    {households.error && (
                        <div className="p-4 text-xs text-red-500">Couldn't load directory: {households.error}</div>
                    )}
                    {!households.loading && filtered.length === 0 && (
                        <div className="p-6 text-center text-xs text-text-disabled dark:text-text-disabled-dark">
                            No matching families
                        </div>
                    )}
                    {filtered.map(h => {
                        const isSel = selected?.id === h.id;
                        const members = (h.people || []).filter(live);
                        const head = headOf(h);
                        const hPhone = primaryPhone(h);
                        const hAddr = addr(h) || (h.zip ? `ZIP ${h.zip}` : "No address");

                        if (viewMode === "list") {
                            return (
                                <button
                                    key={h.id}
                                    type="button"
                                    onClick={() => { setSelectedId(h.id); setMobileDetailOpen(true); }}
                                    className={`w-full text-left px-3 py-2.5 border-b border-black/[0.07] dark:border-white/[0.07] flex items-center justify-between gap-2 transition-colors ${
                                        isSel
                                            ? "bg-surface-accent-200 dark:bg-surface-accent-800"
                                            : "hover:bg-surface-50 dark:hover:bg-surface-900"
                                    }`}
                                >
                                    <div className="min-w-0">
                                        <div className="font-medium text-[13.5px] truncate">{famName(h)} family</div>
                                        <div className="text-xs text-text-disabled dark:text-text-disabled-dark truncate">
                                            {head.first || "—"} · {h.city || h.zip || "No town"}
                                        </div>
                                    </div>
                                    <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-accent-900 text-text-secondary dark:text-text-secondary-dark shrink-0 cms-tabular">
                                        {members.length}
                                    </span>
                                </button>
                            );
                        }

                        return (
                            <button
                                key={h.id}
                                type="button"
                                onClick={() => { setSelectedId(h.id); setMobileDetailOpen(true); }}
                                className={`w-full text-left p-3 rounded-lg border flex flex-col gap-2 transition-colors ${
                                    isSel
                                        ? "bg-surface-accent-200 dark:bg-surface-accent-800 border-black/[0.16] dark:border-white/[0.16]"
                                        : "bg-surface-50 dark:bg-surface-900 border-black/[0.08] dark:border-white/[0.08] hover:border-black/[0.16] dark:hover:border-white/[0.16]"
                                }`}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="font-semibold text-[13.5px] truncate">{famName(h)} family</div>
                                        <div className="text-xs text-text-secondary dark:text-text-secondary-dark truncate">
                                            {members.map(m => m.first).filter(Boolean).slice(0, 4).join(", ") || "No members listed"}
                                        </div>
                                    </div>
                                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-accent-900 text-text-secondary dark:text-text-secondary-dark shrink-0">
                                        {householdParish(h)}
                                    </span>
                                </div>
                                <div className="text-xs text-text-disabled dark:text-text-disabled-dark truncate">{hAddr}</div>
                                <div className="pt-2 border-t border-black/[0.07] dark:border-white/[0.07] flex items-center justify-between text-[11.5px] text-text-disabled dark:text-text-disabled-dark">
                                    <span className="font-mono cms-tabular">{hPhone || "No phone"}</span>
                                    <span className="font-mono cms-tabular">{members.length} {members.length === 1 ? "member" : "members"}</span>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Detail / Editor Column */}
            <div className={`${mobileDetailOpen ? "flex fixed inset-0 z-40 lg:static" : "hidden lg:flex"} flex-1 min-w-0 flex-col h-full bg-surface-50 dark:bg-surface-900 overflow-hidden relative`}>
                {selected ? (
                    <>
                        {/* Detail Header */}
                        <div className="relative z-30 px-4 lg:px-6 pt-3.5 pb-3 lg:pb-0 bg-surface-accent-50 dark:bg-surface-800 border-b border-black/[0.08] dark:border-white/[0.08] shrink-0">
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-2 min-w-0">
                                    <button
                                        type="button"
                                        onClick={() => { setMobileDetailOpen(false); setSectionPickerOpen(false); }}
                                        aria-label="Back to families"
                                        className="lg:hidden w-8 h-8 rounded-md border border-black/[0.1] dark:border-white/[0.1] flex items-center justify-center shrink-0"
                                    >
                                        <ChevronLeft size={16} strokeWidth={1.6}/>
                                    </button>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <h1 className="text-[17px] lg:text-lg font-semibold leading-tight truncate">{famName(selected)} family</h1>
                                            <span className={`inline-flex items-center h-5 px-1.5 rounded text-[11px] font-medium shrink-0 ${
                                                dirty
                                                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                                                    : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400"
                                            }`}>
                                                {dirty ? "Unsaved" : "Saved"}
                                            </span>
                                        </div>
                                        <div className="text-xs text-text-secondary dark:text-text-secondary-dark truncate">
                                            {livingMembers.map(m => m.first).filter(Boolean).join(", ") || "No living members"} · {householdParish(selected)}
                                        </div>
                                    </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    {phone && (
                                        <a
                                            href={`tel:${phone}`}
                                            className="hidden lg:inline-flex h-8 px-2.5 rounded-md bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium items-center gap-1.5"
                                        >
                                            <Phone size={13} strokeWidth={1.6}/> Call
                                        </a>
                                    )}
                                    {addr(selected) && (
                                        <a
                                            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr(selected))}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="hidden lg:inline-flex h-8 px-2.5 rounded-md bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium items-center gap-1.5"
                                        >
                                            <Route size={13} strokeWidth={1.6}/> Route
                                        </a>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => openInFireCMS(selected.id)}
                                        className="h-8 px-2.5 rounded-md bg-primary hover:bg-primary-light text-white text-xs font-medium inline-flex items-center gap-1.5"
                                    >
                                        <SquareArrowOutUpRight size={13} strokeWidth={1.6}/>
                                        <span className="hidden sm:inline">FireCMS editor</span>
                                        <span className="sm:hidden">Edit all</span>
                                    </button>
                                </div>
                            </div>

                            {/* Mobile Top-Anchored Section Picker + Prev/Next Stepper (no horizontal tab scroll) */}
                            <div className="lg:hidden mt-3 flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setSectionPickerOpen(v => !v)}
                                    className="flex-1 h-10 px-3 rounded-lg bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.12] dark:border-white/[0.14] flex items-center justify-between gap-2 text-left"
                                >
                                    <span className="flex items-center gap-2 min-w-0">
                                        <span className="text-primary dark:text-[#e88b8b] shrink-0">{currentSection.icon}</span>
                                        <span className="font-medium text-[13.5px] truncate">{currentSection.label}</span>
                                        <span className="font-mono text-[11px] text-text-disabled dark:text-text-disabled-dark cms-tabular">
                                            {currentSectionIndex + 1}/{sections.length}
                                        </span>
                                    </span>
                                    <ChevronDown
                                        size={16}
                                        strokeWidth={1.6}
                                        className={`text-text-disabled dark:text-text-disabled-dark transition-transform duration-150 ${sectionPickerOpen ? "rotate-180" : ""}`}
                                    />
                                </button>
                                <div className="flex rounded-lg overflow-hidden border border-black/[0.12] dark:border-white/[0.14] bg-surface-100 dark:bg-surface-accent-900">
                                    <button
                                        type="button"
                                        disabled={currentSectionIndex <= 0}
                                        onClick={() => stepSection(-1)}
                                        aria-label="Previous section"
                                        className="w-9 h-10 flex items-center justify-center border-r border-black/[0.08] dark:border-white/[0.08] disabled:opacity-35"
                                    >
                                        <ChevronLeft size={15} strokeWidth={1.6}/>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={currentSectionIndex >= sections.length - 1}
                                        onClick={() => stepSection(1)}
                                        aria-label="Next section"
                                        className="w-9 h-10 flex items-center justify-center disabled:opacity-35"
                                    >
                                        <ChevronRight size={15} strokeWidth={1.6}/>
                                    </button>
                                </div>
                            </div>

                            {/* Desktop Underline Tabs */}
                            <div className="hidden lg:flex gap-1 mt-3">
                                {sections.map(s => (
                                    <button
                                        key={s.id}
                                        type="button"
                                        onClick={() => setDetailTab(s.id)}
                                        className={`h-8 px-3 text-[13px] border-b-2 transition-colors ${
                                            detailTab === s.id
                                                ? "border-primary text-primary dark:text-[#e88b8b] font-medium"
                                                : "border-transparent text-text-secondary dark:text-text-secondary-dark hover:text-text-primary dark:hover:text-text-primary-dark"
                                        }`}
                                    >
                                        {s.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Top-Anchored Dropdown Sheet for Mobile Section Picker */}
                        {sectionPickerOpen && (
                            <div className="lg:hidden absolute inset-x-0 top-[116px] bottom-0 z-20">
                                <div
                                    className="absolute inset-0 bg-black/45"
                                    onClick={() => setSectionPickerOpen(false)}
                                />
                                <div className="cms-drop-down relative z-10 bg-surface-accent-50 dark:bg-surface-800 border-b border-black/[0.14] dark:border-white/[0.14] rounded-b-2xl p-3 shadow-2xl flex flex-col gap-1">
                                    {sections.map(s => {
                                        const isCur = s.id === detailTab;
                                        return (
                                            <button
                                                key={s.id}
                                                type="button"
                                                onClick={() => { setDetailTab(s.id); setSectionPickerOpen(false); }}
                                                className={`px-3 py-2.5 rounded-lg flex items-center justify-between gap-3 text-left transition-colors ${
                                                    isCur
                                                        ? "bg-primary/10 dark:bg-primary/20"
                                                        : "hover:bg-surface-100 dark:hover:bg-surface-accent-900"
                                                }`}
                                            >
                                                <div className="flex items-center gap-3 min-w-0">
                                                    <span className={isCur ? "text-primary dark:text-[#e88b8b]" : "text-text-disabled dark:text-text-disabled-dark"}>
                                                        {s.icon}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className={`text-sm truncate ${isCur ? "font-semibold text-primary dark:text-[#e88b8b]" : "font-medium"}`}>
                                                            {s.label}
                                                        </div>
                                                        <div className="text-xs text-text-disabled dark:text-text-disabled-dark truncate">
                                                            {s.sub}
                                                        </div>
                                                    </div>
                                                </div>
                                                {isCur && (
                                                    <span className="text-primary dark:text-[#e88b8b] shrink-0">
                                                        <Check size={16} strokeWidth={2}/>
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Detail Scroll Body */}
                        <div className="flex-1 overflow-y-auto p-4 lg:p-6">
                            <div className="max-w-3xl flex flex-col gap-4">
                                {detailTab === "edit" && (
                                    <>
                                        <section className="p-4 rounded-lg bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08]">
                                            <div className="flex items-center justify-between mb-3">
                                                <h2 className="text-[13px] font-semibold">Household address</h2>
                                                <span className="font-mono text-[11px] text-text-disabled dark:text-text-disabled-dark">
                                                    households/{selected.id}
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                <label className="sm:col-span-2 flex flex-col gap-1">
                                                    <span className="text-xs text-text-secondary dark:text-text-secondary-dark">Street address</span>
                                                    <input
                                                        value={street}
                                                        onChange={e => { setStreet(e.target.value); setDirty(true); }}
                                                        placeholder="No street address"
                                                        className="h-9 sm:h-9 px-2.5 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.14] dark:border-white/[0.14] focus:border-primary text-[13.5px] outline-none"
                                                    />
                                                </label>
                                                <label className="flex flex-col gap-1">
                                                    <span className="text-xs text-text-secondary dark:text-text-secondary-dark">City</span>
                                                    <input
                                                        value={city}
                                                        onChange={e => { setCity(e.target.value); setDirty(true); }}
                                                        className="h-9 px-2.5 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.14] dark:border-white/[0.14] focus:border-primary text-[13.5px] outline-none"
                                                    />
                                                </label>
                                                <div className="grid grid-cols-2 gap-2">
                                                    <label className="flex flex-col gap-1">
                                                        <span className="text-xs text-text-secondary dark:text-text-secondary-dark">State</span>
                                                        <input
                                                            value={stateCode}
                                                            onChange={e => { setStateCode(e.target.value); setDirty(true); }}
                                                            className="h-9 px-2.5 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.14] dark:border-white/[0.14] focus:border-primary text-[13.5px] outline-none"
                                                        />
                                                    </label>
                                                    <label className="flex flex-col gap-1">
                                                        <span className="text-xs text-text-secondary dark:text-text-secondary-dark">ZIP code</span>
                                                        <input
                                                            value={zip}
                                                            onChange={e => { setZip(e.target.value); setDirty(true); }}
                                                            className="h-9 px-2.5 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.14] dark:border-white/[0.14] focus:border-primary font-mono text-[13px] outline-none"
                                                        />
                                                    </label>
                                                </div>
                                            </div>
                                        </section>

                                        <section className="p-4 rounded-lg bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08]">
                                            <div className="flex items-center justify-between mb-3">
                                                <h2 className="text-[13px] font-semibold">Household members ({livingMembers.length})</h2>
                                                <button
                                                    type="button"
                                                    onClick={() => openInFireCMS(selected.id)}
                                                    className="h-7 px-2.5 rounded-md bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium"
                                                >
                                                    Edit members in FireCMS
                                                </button>
                                            </div>
                                            <div className="flex flex-col gap-2">
                                                {livingMembers.map(m => (
                                                    <div
                                                        key={m.id}
                                                        className="px-3 py-2 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.07] dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2 text-[13px]"
                                                    >
                                                        <div>
                                                            <span className="font-medium">{m.first} {m.last}</span>
                                                            {m.relation && (
                                                                <span className="ml-2 text-xs text-text-disabled dark:text-text-disabled-dark">{m.relation}</span>
                                                            )}
                                                        </div>
                                                        <div className="flex items-center gap-3 text-xs text-text-secondary dark:text-text-secondary-dark font-mono cms-tabular">
                                                            {m.phone && <span>{m.phone}</span>}
                                                            {m.dob && <span>{m.dob}</span>}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </section>
                                    </>
                                )}

                                {detailTab === "visits" && clergy && (
                                    <section className="p-4 rounded-lg bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08]">
                                        <h2 className="text-[13px] font-semibold mb-3">Log pastoral visit</h2>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            <label className="flex flex-col gap-1">
                                                <span className="text-xs text-text-secondary dark:text-text-secondary-dark">Date</span>
                                                <input
                                                    type="date"
                                                    value={visitDate}
                                                    onChange={e => setVisitDate(e.target.value)}
                                                    className="h-9 px-2.5 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.14] dark:border-white/[0.14] font-mono text-[13px] outline-none"
                                                />
                                            </label>
                                            <label className="flex flex-col gap-1">
                                                <span className="text-xs text-text-secondary dark:text-text-secondary-dark">Visit type</span>
                                                <select
                                                    value={visitType}
                                                    onChange={e => setVisitType(e.target.value as VisitType)}
                                                    className="h-9 px-2.5 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.14] dark:border-white/[0.14] text-[13.5px] outline-none"
                                                >
                                                    {VISIT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                                                </select>
                                            </label>
                                            <label className="flex flex-col gap-1">
                                                <span className="text-xs text-text-secondary dark:text-text-secondary-dark">Follow-up date (optional)</span>
                                                <input
                                                    type="date"
                                                    value={followUpDate}
                                                    onChange={e => setFollowUpDate(e.target.value)}
                                                    className="h-9 px-2.5 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.14] dark:border-white/[0.14] font-mono text-[13px] outline-none"
                                                />
                                            </label>
                                            <label className="sm:col-span-2 flex flex-col gap-1">
                                                <span className="text-xs text-text-secondary dark:text-text-secondary-dark">Notes (clergy and admins only)</span>
                                                <textarea
                                                    value={visitNotes}
                                                    onChange={e => setVisitNotes(e.target.value)}
                                                    rows={3}
                                                    placeholder="Add pastoral notes or prayer requests"
                                                    className="p-2.5 rounded-md bg-surface-50 dark:bg-surface-900 border border-black/[0.14] dark:border-white/[0.14] focus:border-primary text-[13.5px] outline-none"
                                                />
                                            </label>
                                        </div>
                                        <div className="mt-3 flex justify-end">
                                            <button
                                                type="button"
                                                onClick={submitVisit}
                                                className="h-8 px-3.5 rounded-md bg-primary hover:bg-primary-light text-white text-xs font-medium"
                                            >
                                                Save visit
                                            </button>
                                        </div>
                                    </section>
                                )}

                                {detailTab === "summary" && (
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <div className="p-4 rounded-lg bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08]">
                                            <div className="text-xs text-text-disabled dark:text-text-disabled-dark">Phone</div>
                                            <div className="font-mono text-[13px] font-medium mt-1 cms-tabular">{phone || "—"}</div>
                                        </div>
                                        <div className="p-4 rounded-lg bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08]">
                                            <div className="text-xs text-text-disabled dark:text-text-disabled-dark">Email</div>
                                            <div className="text-[13px] font-medium mt-1 truncate">{email || "—"}</div>
                                        </div>
                                        <div className="p-4 rounded-lg bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08]">
                                            <div className="text-xs text-text-disabled dark:text-text-disabled-dark">Sunday church</div>
                                            <div className="text-[13px] font-medium mt-1">{householdParish(selected)}</div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Context-Aware Sticky Footer */}
                        {dirty ? (
                            <div className="px-4 lg:px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-surface-accent-50 dark:bg-surface-800 border-t border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
                                <span className="hidden sm:inline text-xs text-text-disabled dark:text-text-disabled-dark">
                                    Unsaved address changes
                                </span>
                                <div className="flex items-center gap-2 w-full sm:w-auto">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setStreet(selected.street || "");
                                            setCity(selected.city || "");
                                            setStateCode(selected.state || "");
                                            setZip(selected.zip || "");
                                            setDirty(false);
                                        }}
                                        className="h-10 lg:h-8 px-3 rounded-lg lg:rounded-md bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium"
                                    >
                                        Discard
                                    </button>
                                    <button
                                        type="button"
                                        onClick={saveAddress}
                                        className="flex-1 sm:flex-none h-10 lg:h-8 px-4 rounded-lg lg:rounded-md bg-primary hover:bg-primary-light text-white text-xs font-medium"
                                    >
                                        Save address
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="lg:hidden px-4 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-surface-accent-50 dark:bg-surface-800 border-t border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2 shrink-0">
                                {phone && (
                                    <a
                                        href={`tel:${phone}`}
                                        className="flex-1 h-10 rounded-lg bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium inline-flex items-center justify-center gap-1.5"
                                    >
                                        <Phone size={14} strokeWidth={1.6}/> Call
                                    </a>
                                )}
                                {addr(selected) && (
                                    <a
                                        href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr(selected))}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex-1 h-10 rounded-lg bg-surface-100 dark:bg-surface-accent-900 border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium inline-flex items-center justify-center gap-1.5"
                                    >
                                        <Route size={14} strokeWidth={1.6}/> Route
                                    </a>
                                )}
                                {clergy && detailTab !== "visits" && (
                                    <button
                                        type="button"
                                        onClick={() => setDetailTab("visits")}
                                        className="flex-1 h-10 rounded-lg bg-primary text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                                    >
                                        <Heart size={14} strokeWidth={1.6}/> Log visit
                                    </button>
                                )}
                            </div>
                        )}
                    </>
                ) : (
                    <div className="flex-1 flex items-center justify-center text-sm text-text-disabled dark:text-text-disabled-dark">
                        Select a family to view or edit
                    </div>
                )}
            </div>
        </div>
    );
}
