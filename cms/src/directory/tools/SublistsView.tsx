/** Sublists: saved groups from filters, their members, and printable rosters (clergy and admins only). */
import React, { useEffect, useMemo, useState } from "react";
import type { Household, Tier } from "../types";
import { COLLECTIONS, RANKS, TIERS } from "../types";
import { age, famLabel, famName, fullName, gradeLabel, gradeNum, isoDay, live, norm, PARISHES, STATUSES, allPeople } from "../people";
import { toCSV } from "../csv";
import {
    type FilterContext, matching, members, rosterHTML, rosterRows, type SavedSublist, type SublistFilter, usesTier
} from "../sublists";
import { loadTiers, saveSublist, useLive } from "./data";
import { Btn, download, Empty, inputClass, Note, Page, Panel, phoneFull, StackLabel, printPage, safeName, stackOnSmall, tap, useNotify, useRun } from "./ui";

export function SublistsView() {
    const households = useLive<Household>(COLLECTIONS.households);
    const sublists = useLive<SavedSublist>(COLLECTIONS.sublists);
    const [open, setOpen] = useState<string | null>(null);
    const [builder, setBuilder] = useState<{ edit?: SavedSublist } | null>(null);
    const [builderTier, setBuilderTier] = useState(false);

    const active = useMemo(() => sublists.docs.filter(s => !s.archived).sort((a, b) => String(a.name).localeCompare(String(b.name))), [sublists.docs]);
    // Engagement tiers live in each family's pastoral/levels, so they're read
    // only when a filter needs them: one read per family.
    const needTiers = (!!builder && builderTier) || active.some(s => s.type === "auto" && usesTier(s.filter));
    const tiers = useTiers(households.docs, needTiers);
    const ctx: FilterContext = useMemo(() => ({ households: households.docs, tierOf: tiers ? (h: string, p: string) => tiers[h + ":" + p] : undefined }),
        [households.docs, tiers]);
    const current = active.find(s => s.id === open);

    const error = households.error || sublists.error;
    return <Page title="Sublists" sub="Groups built from filters. Static lists stay fixed. Auto-updating lists follow their filter."
                 actions={!builder && <Btn small={false} onClick={() => { setBuilder({}); setOpen(null); }}>New sublist from filter</Btn>}>
        {error && <Empty>Couldn’t load sublists: {error}</Empty>}
        {builder && <Builder key={builder.edit?.id || "new"} edit={builder.edit} ctx={ctx} tiersReady={!!tiers} onTier={setBuilderTier}
                             onDone={id => { setBuilder(null); if (id) setOpen(id); }}/>}
        {current && !builder && <Detail s={current} ctx={ctx} tiersReady={!!tiers || !usesTier(current.filter)}
                                        onClose={() => setOpen(null)} onEdit={() => setBuilder({ edit: current })}/>}
        {sublists.loading || households.loading ? <Empty>Loading…</Empty>
            : !active.length ? <Empty>No sublists yet. Choose New sublist from filter to build one.</Empty>
                : <Panel>
                    <table className="w-full text-sm">
                        <thead><tr className="text-left"><th className="p-1">Name</th><th className="p-1">Type</th><th className="p-1">Members</th></tr></thead>
                        <tbody>{active.map(s => <tr key={s.id} className="border-t border-surface-200 dark:border-surface-700 cursor-pointer hover:bg-surface-100 dark:hover:bg-surface-800"
                                                    onClick={() => { setOpen(s.id); setBuilder(null); }}>
                            <td className="p-1 pointer-coarse:py-3"><button className="font-semibold text-left">{s.name}</button></td>
                            <td className="p-1">{s.type === "auto" ? "Auto-updating" : "Static"}</td>
                            <td className="p-1">{s.type === "auto" && usesTier(s.filter) && !tiers ? "…" : members(s, ctx).length}</td>
                        </tr>)}</tbody>
                    </table>
                </Panel>}
    </Page>;
}

function useTiers(households: Household[], need: boolean): Record<string, Tier> | null {
    const [tiers, setTiers] = useState<Record<string, Tier> | null>(null);
    const notify = useNotify();
    const ids = useMemo(() => households.filter(h => !h.archived).map(h => h.id).sort().join(","), [households]);
    useEffect(() => {
        if (!need || !ids) return;
        let stop = false;
        loadTiers(ids.split(",")).then(t => { if (!stop) setTiers(t); })
            .catch(e => { console.error(e); notify("Couldn’t read engagement levels: " + e.message, true); });
        return () => { stop = true; };
    }, [need, ids, notify]);
    return tiers;
}

const L = ({ label, children }: { label: string; children: React.ReactNode }) =>
    <label className="flex flex-col gap-1 text-sm">{label}{children}</label>;

const blank: SublistFilter = { miles: 5, status: [] };

function Builder({ edit, ctx, tiersReady, onTier, onDone }: {
    edit?: SavedSublist; ctx: FilterContext; tiersReady: boolean; onTier: (on: boolean) => void; onDone: (id?: string) => void;
}) {
    const run = useRun();
    const [f, setF] = useState<SublistFilter>({ ...blank, ...(edit?.filter || {}) });
    const [name, setName] = useState("");
    const [type, setType] = useState<"static" | "auto">("static");
    const [err, setErr] = useState("");
    const m = useMemo(() => matching(f, ctx), [f, ctx]);
    const waiting = usesTier(f) && !tiersReady;
    // Ask for engagement levels only once the tier filter is used.
    useEffect(() => { onTier(usesTier(f)); }, [f, onTier]);
    const set = (k: keyof SublistFilter) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
    const families = useMemo(() => ctx.households.filter(h => !h.archived).sort((a, b) => famLabel(a).localeCompare(famLabel(b))), [ctx.households]);

    const save = async () => {
        if (edit) {
            const ok = await run(() => saveSublist({ ...edit, filter: f }), "Filter saved");
            if (ok) onDone(edit.id);
            return;
        }
        if (!name.trim()) { setErr("Give the sublist a name."); return; }
        if (waiting) { setErr("Wait for engagement levels to load."); return; }
        let id = "";
        const ok = await run(async () => {
            id = await saveSublist({
                name: name.trim(), type, filter: type === "auto" ? f : {}, memberIds: type === "static" ? m.map(x => x.p.id) : [],
                archived: false, created: isoDay()
            });
        }, "Sublist created");
        if (ok) onDone(id);
    };

    const grades = [["", "Any"], ...Array.from({ length: 14 }, (_, i) => [String(i - 1), gradeLabel(i - 1)])];

    return <Panel title={edit ? "Edit filter: " + edit.name : "New sublist from filter"}>
        <Note>The preview updates as you change the filter.</Note>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <L label="Grade from"><select className={inputClass} value={String(f.gradeMin ?? "")} onChange={set("gradeMin")}>{grades.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></L>
            <L label="Grade to"><select className={inputClass} value={String(f.gradeMax ?? "")} onChange={set("gradeMax")}>{grades.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></L>
            <L label="Age from"><input className={inputClass} type="number" min="0" value={String(f.ageMin ?? "")} onChange={set("ageMin")}/></L>
            <L label="Age to"><input className={inputClass} type="number" min="0" value={String(f.ageMax ?? "")} onChange={set("ageMax")}/></L>
            <L label="Sex"><select className={inputClass} value={f.sex || ""} onChange={set("sex")}><option value="">Any</option><option value="M">Male</option><option value="F">Female</option></select></L>
            <L label="Deacon rank"><select className={inputClass} value={f.rank || ""} onChange={set("rank")}>
                <option value="">Any</option><option value="any">Any rank</option>{RANKS.filter(Boolean).map(r => <option key={r}>{r}</option>)}</select></L>
            <L label="Engagement tier"><select className={inputClass} value={f.tier || ""} onChange={set("tier")}>
                <option value="">Any</option><option value="unset">Not yet set</option>{TIERS.map(t => <option key={t}>{t}</option>)}</select></L>
            <L label="Sunday church"><select className={inputClass} value={f.parish || ""} onChange={set("parish")}>
                <option value="">Any</option>{PARISHES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="unset">Not set</option></select></L>
            <L label="Service interest contains"><input className={inputClass} value={f.interest || ""} onChange={set("interest")}/></L>
            <L label="Name or address contains"><input className={inputClass} value={f.text || ""} onChange={set("text")}/></L>
            <L label="Near this family"><select className={inputClass} value={f.nearHid || ""} onChange={set("nearHid")}>
                <option value="">Anywhere</option>{families.map(h => <option key={h.id} value={h.id}>{famLabel(h)}</option>)}</select></L>
            <L label="Within miles"><input className={inputClass} type="number" min="0" step="0.5" value={String(f.miles ?? 5)} onChange={set("miles")}/></L>
        </div>
        <div className="text-sm flex flex-wrap gap-x-3 items-center">
            <Note>Status (leave all unchecked for everyone living):</Note>
            {STATUSES.map(([k, l]) => <label key={k} className={"flex items-center gap-1 " + tap}>
                <input type="checkbox" checked={(f.status || []).includes(k)}
                       onChange={e => setF({ ...f, status: e.target.checked ? [...(f.status || []), k] : (f.status || []).filter(x => x !== k) })}/>{l}
            </label>)}
        </div>
        {!edit && <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <L label="Sublist name"><input className={inputClass} placeholder="For example, Sunday School 3rd to 5th" value={name} onChange={e => setName(e.target.value)}/></L>
            <L label="Type"><select className={inputClass} value={type} onChange={e => setType(e.target.value as "static" | "auto")}>
                <option value="static">Static (fixed list, edit by hand)</option>
                <option value="auto">Auto-updating (follows the filter)</option></select></L>
        </div>}
        <div>
            <b>{waiting ? "Loading engagement levels…" : m.length + " people match"}</b>
            {!waiting && <Note className="block">{m.slice(0, 25).map(x => fullName(x.p)).join(", ")}{m.length > 25 ? ", and " + (m.length - 25) + " more" : ""}</Note>}
        </div>
        {err && <Note className="text-red-600">{err}</Note>}
        <div className="flex flex-wrap gap-2"><Btn onClick={save}>{edit ? "Save filter" : "Create sublist"}</Btn><Btn ghost onClick={() => onDone()}>Cancel</Btn></div>
    </Panel>;
}

function Detail({ s, ctx, tiersReady, onClose, onEdit }: { s: SavedSublist; ctx: FilterContext; tiersReady: boolean; onClose: () => void; onEdit: () => void }) {
    const run = useRun();
    const notify = useNotify();
    const [q, setQ] = useState("");
    const m = useMemo(() => members(s, ctx), [s, ctx]);
    const have = new Set(s.memberIds || []);
    const found = q.trim() ? allPeople(ctx.households).filter(x => live(x.p) && !have.has(x.p.id) && norm(fullName(x.p)).includes(norm(q))).slice(0, 6) : [];
    const fname = safeName(s.name);
    const setIds = (ids: string[]) => run(() => saveSublist({ ...s, memberIds: ids }));

    return <Panel title={s.name}>
        <Note>{s.type === "auto" ? "Auto-updating from its filter" : "Static list"}, {tiersReady ? m.length + " people" : "loading…"}</Note>
        <div className="flex flex-wrap gap-2">
            <Btn onClick={() => download(fname + "-roster.csv", toCSV(rosterRows(m)), "text/csv")}>Roster CSV</Btn>
            <Btn ghost onClick={() => { if (!printPage(rosterHTML(s.name, m))) notify("Allow pop-ups to print, or use Download roster page.", true); }}>Print roster</Btn>
            <Btn ghost onClick={() => download(fname + "-roster.html", rosterHTML(s.name, m), "text/html")}>Download roster page</Btn>
            {s.type === "auto" && <Btn ghost onClick={onEdit}>Edit filter</Btn>}
            <Btn danger onClick={() => {
                if (window.confirm("Archive this sublist?")) run(() => saveSublist({ ...s, archived: true }), "Archived").then(ok => ok && onClose());
            }}>Archive sublist</Btn>
            <Btn ghost onClick={onClose}>Close</Btn>
        </div>
        {s.type !== "auto" && <div className="flex flex-col gap-1">
            <label className="text-sm max-sm:flex max-sm:flex-col max-sm:gap-1">Add a person <input className={inputClass + " sm:ml-2 w-72 " + phoneFull} type="search" placeholder="Type a name" value={q} onChange={e => setQ(e.target.value)}/></label>
            {q.trim() && (found.length ? found.map(x => <div key={x.p.id} className="text-sm flex items-center gap-2">
                {fullName(x.p)} <Note>({famName(x.h)} family)</Note>
                <Btn ghost onClick={() => setIds([...(s.memberIds || []), x.p.id])}>Add</Btn>
            </div>) : <Note>No match.</Note>)}
        </div>}
        <div className="overflow-x-auto"><table className={"w-full text-sm " + stackOnSmall}>
            <thead><tr className="text-left"><th className="p-1">Name</th><th className="p-1">Age and grade</th><th className="p-1">Phone</th><th className="p-1">Family</th>{s.type !== "auto" && <th/>}</tr></thead>
            <tbody>{m.map(({ p, h }) => {
                const a = age(p.dob), g = gradeLabel(gradeNum(p));
                const kid = a !== null ? a < 19 : p.ageGroup === "Under 18";
                return <tr key={h.id + p.id} className="border-t border-surface-200 dark:border-surface-700">
                    <td className="p-1 font-semibold">{fullName(p)}</td>
                    <td className="p-1"><StackLabel>Age and grade</StackLabel>{a !== null ? a : p.ageGroup || ""}{g && kid ? " · " + (g === "K" ? "Kindergarten" : g === "Pre-K" ? g : g + " grade") : ""}</td>
                    <td className="p-1 max-lg:empty:hidden">{p.phone && <StackLabel>Phone</StackLabel>}{p.phone || ""}</td>
                    <td className="p-1"><StackLabel>Family</StackLabel>{famName(h)}</td>
                    {s.type !== "auto" && <td className="p-1"><Btn ghost onClick={() => setIds((s.memberIds || []).filter(i => i !== p.id))}>Remove</Btn></td>}
                </tr>;
            })}</tbody>
        </table></div>
    </Panel>;
}
