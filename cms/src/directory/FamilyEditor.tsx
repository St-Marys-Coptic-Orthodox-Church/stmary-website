import React, { useRef, useState } from "react";
import type { FieldProps } from "@firecms/core";
import type { Household, Person } from "./types";
import { RANKS } from "./types";
import { age, BANDS, fmtDate, gradeLabel, gradeNum, headOf, MONTHS, PARISHES, relLabel, RELS, STATUSES, statName } from "./people";
import { familyParishes } from "./familyList";
import { headCandidates } from "./health";
import { inputClass } from "./tools/ui";

// The Family tab of the family editor: "Address & settings" and the people on the left,
// the chosen one's details on the right. It is the `people` field's custom Field, and
// edits the address and flags through the form too, so FireCMS still validates and
// saves the whole family (and onFamilyPreSave still gives new people an id and records
// status changes).

type Sel = number | "family";

const label = "block text-[11px] font-medium text-text-secondary dark:text-text-secondary-dark mb-1";
const section = "text-[11px] font-semibold tracking-wide text-text-disabled dark:text-text-disabled-dark mt-6 mb-2.5 first:mt-0";
const input = inputClass + " w-full disabled:opacity-60";
const muted = "text-text-secondary dark:text-text-secondary-dark";

function initials(p: Person): string {
    return ((p.first?.[0] || "") + (p.last?.[0] || "")).toUpperCase() || "?";
}

function Text({ name, value, onChange, disabled, max = 100, type = "text", hint }: {
    name: string; value: unknown; onChange: (v: string) => void; disabled?: boolean; max?: number; type?: string; hint?: string;
}) {
    return <label className="block min-w-0">
        <span className={label}>{name}</span>
        <input type={type} className={input} value={value == null ? "" : String(value)} maxLength={max}
               disabled={disabled} onChange={e => onChange(e.target.value)}/>
        {hint && <span className={"block text-[11px] mt-1 " + muted}>{hint}</span>}
    </label>;
}

function Choice({ name, value, options, onChange, disabled, hint }: {
    name: string; value: unknown; options: [string, string][]; onChange: (v: string) => void; disabled?: boolean; hint?: string;
}) {
    return <label className="block min-w-0">
        <span className={label}>{name}</span>
        <select className={input} value={value == null ? "" : String(value)} disabled={disabled} onChange={e => onChange(e.target.value)}>
            {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {hint && <span className={"block text-[11px] mt-1 " + muted}>{hint}</span>}
    </label>;
}

function Check({ name, checked, onChange, disabled, hint }: {
    name: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string;
}) {
    return <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" className="mt-0.5" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)}/>
        <span>{name}{hint && <span className={"block text-[11px] " + muted}>{hint}</span>}</span>
    </label>;
}

const grid = "grid gap-x-3.5 gap-y-3 grid-cols-1 sm:grid-cols-2";
const num = (v: string): number | "" => (v === "" ? "" : Number(v));

function PersonForm({ p, set, onRemove, disabled }: {
    p: Person; set: (patch: Partial<Person>) => void; onRemove: () => void; disabled?: boolean;
}) {
    const grade = gradeNum({ ...p, gradeOverride: undefined });
    const years = age(p.dob);
    const kid = p.relation !== "head" && p.relation !== "spouse" && years !== null && years < 18;
    const sub = [relLabel(p), kid && gradeLabel(gradeNum(p)) && `${gradeLabel(gradeNum(p))} grade`, years !== null && `${years} years old`]
        .filter(Boolean).join(" · ");
    return <div>
        <div className="flex items-center gap-3.5 mb-6">
            <span aria-hidden className="w-12 h-12 rounded-full flex items-center justify-center text-base font-semibold bg-primary/10 text-primary dark:bg-primary/20 dark:text-primary-light">
                {initials(p)}
            </span>
            <div className="min-w-0">
                <div className="text-lg font-semibold truncate">{[p.first, p.last].filter(Boolean).join(" ") || "New person"}</div>
                <div className={"text-[13px] " + muted}>{sub}</div>
            </div>
            {!disabled && <button type="button" onClick={onRemove}
                                  className="ml-auto text-[13px] font-medium text-red-700 dark:text-red-400 hover:underline px-2 py-1">Remove</button>}
        </div>

        <div className={section}>NAME</div>
        <div className={grid}>
            <Text name="First name" value={p.first} onChange={v => set({ first: v })} disabled={disabled}/>
            <Text name="Last name" value={p.last} onChange={v => set({ last: v })} disabled={disabled}/>
            <Text name="Nickname" value={p.nickname} onChange={v => set({ nickname: v })} disabled={disabled}/>
            <Text name="Baptismal or Coptic name" value={p.copticName} onChange={v => set({ copticName: v })} disabled={disabled}/>
        </div>

        <div className={section}>FAMILY & BIRTHDAY</div>
        <div className={grid}>
            <Choice name="Relation" value={p.relation} options={[["", "Choose…"], ...RELS]}
                    onChange={v => set({ relation: v as Person["relation"] })} disabled={disabled}/>
            <Choice name="Sex" value={p.sex} options={[["", "—"], ["M", "Male"], ["F", "Female"]]}
                    onChange={v => set({ sex: v as Person["sex"] })} disabled={disabled}/>
            <Text name="Birthday" type="date" value={p.dob} onChange={v => set({ dob: v })} disabled={disabled}/>
            {!p.dob && <>
                <Choice name="Birthday month (if no full date)" value={p.bmonth}
                        options={[["", "—"], ...MONTHS.map((m, i): [string, string] => [String(i), m])]}
                        onChange={v => set({ bmonth: num(v) })} disabled={disabled}/>
                <Text name="Birthday day" type="number" value={p.bday} onChange={v => set({ bday: num(v) })} disabled={disabled}/>
                <Choice name="Age group (if no birthday)" value={p.ageGroup} options={[["", "—"], ...BANDS.map((b): [string, string] => [b, b])]}
                        onChange={v => set({ ageGroup: v })} disabled={disabled}/>
            </>}
            {(grade !== null || (p.gradeOverride ?? "") !== "") && <Choice name="Grade" value={p.gradeOverride ?? ""}
                    options={[["", grade === null ? "From birthday" : `${gradeLabel(grade)} (from birthday)`],
                        ...Array.from({ length: 14 }, (_, i): [string, string] => [String(i - 1), gradeLabel(i - 1)])]}
                    onChange={v => set({ gradeOverride: num(v) })} disabled={disabled} hint="Change only if wrong"/>}
            <div className="sm:col-span-2 flex flex-wrap gap-x-6 gap-y-2">
                <Check name="Related by marriage (in-law)" checked={!!p.byMarriage} onChange={v => set({ byMarriage: v })} disabled={disabled}/>
                {p.approx && <Check name="Approximate birthday" checked onChange={v => set({ approx: v })} disabled={disabled}/>}
            </div>
        </div>

        <div className={section}>CONTACT</div>
        <div className="grid gap-x-3.5 gap-y-3 grid-cols-1 sm:grid-cols-2">
            <Text name="Phone" type="tel" value={p.phone} max={50} onChange={v => set({ phone: v })} disabled={disabled}/>
            <Text name="Email" type="email" value={p.email} max={200} onChange={v => set({ email: v })} disabled={disabled}/>
        </div>

        <div className={section}>CHURCH</div>
        <div className={grid}>
            <Choice name="Membership" value={p.status || "active"} options={STATUSES}
                    onChange={v => set({ status: v as Person["status"] })} disabled={disabled}
                    hint="Changes are added to the status history on save"/>
            <Choice name="Sundays at" value={p.parish} options={[["", "Not set"], ...PARISHES]}
                    onChange={v => set({ parish: v as Person["parish"] })} disabled={disabled}/>
            <Choice name="Deacon rank" value={p.rank} options={RANKS.map((r): [string, string] => [r, r || "—"])}
                    onChange={v => set({ rank: v })} disabled={disabled}/>
            {p.status === "reposed" &&
                <Text name="Date of repose" type="date" value={p.reposeDate} onChange={v => set({ reposeDate: v })} disabled={disabled}/>}
        </div>

        <div className={section}>SERVICE</div>
        <div className="grid gap-x-3.5 gap-y-3 grid-cols-1 sm:grid-cols-2">
            <Text name="Occupation" value={p.occupation} max={200} onChange={v => set({ occupation: v })} disabled={disabled}/>
            <Text name="Service interests and talents" value={p.interests} max={1000} onChange={v => set({ interests: v })} disabled={disabled}/>
        </div>

        {(p.uid || (p.statusHistory?.length ?? 0) > 0) && <div className={"mt-6 text-[12px] flex flex-col gap-1 " + muted}>
            {p.uid && <div>Linked to a website account.</div>}
            {p.statusHistory?.length ? <div>Status history: {p.statusHistory.map(s => `${statName(s.status)} (${fmtDate(s.date)})`).join(" → ")}</div> : null}
        </div>}
    </div>;
}

function FamilyForm({ h, set, disabled }: { h: Partial<Household>; set: (key: keyof Household, v: unknown) => void; disabled?: boolean }) {
    return <div>
        <div className="text-lg font-semibold mb-6">Address & settings</div>
        <div className={section}>ADDRESS</div>
        <div className="grid gap-x-3.5 gap-y-3 grid-cols-1 sm:grid-cols-[2fr_1.3fr_.6fr_.9fr]">
            <Text name="Street" value={h.street} max={300} onChange={v => set("street", v)} disabled={disabled}/>
            <Text name="City" value={h.city} onChange={v => set("city", v)} disabled={disabled}/>
            <Text name="State" value={h.state} max={50} onChange={v => set("state", v)} disabled={disabled}/>
            <Text name="ZIP" value={h.zip} max={20} onChange={v => set("zip", v)} disabled={disabled}/>
        </div>
        <div className={section}>SETTINGS</div>
        <div className="flex flex-col gap-3">
            <Check name="Unlisted" hint="Leave the street address out of printed and exported lists." checked={!!h.unlisted}
                   onChange={v => set("unlisted", v)} disabled={disabled}/>
            <Check name="Archived" hint="Hidden from lists, kept for the record. Use this instead of deleting." checked={!!h.archived}
                   onChange={v => set("archived", v)} disabled={disabled}/>
        </div>
        <div className={section}>MAP PIN</div>
        <div className="grid gap-x-3.5 gap-y-3 grid-cols-1 sm:grid-cols-3">
            <Text name="Latitude" type="number" value={h.lat} onChange={v => set("lat", v === "" ? null : Number(v))} disabled={disabled}/>
            <Text name="Longitude" type="number" value={h.lng} onChange={v => set("lng", v === "" ? null : Number(v))} disabled={disabled}/>
            <Text name="Pin precision" value={h.geoPrecision} max={20} onChange={v => set("geoPrecision", v)} disabled={disabled}
                  hint={'"zip" means the pin is at the ZIP code'}/>
        </div>
    </div>;
}

/** Every message in FireCMS's (possibly nested) validation error, once each. */
function messages(e: unknown): string[] {
    if (!e) return [];
    if (typeof e === "string") return [e];
    if (typeof e === "object") return [...new Set(Object.values(e as object).flatMap(messages))];
    return [];
}

export function FamilyEditor({ value, setValue, context, disabled, error, showError }: FieldProps<Person[]>) {
    const people = Array.isArray(value) ? value : [];
    const [sel, setSelState] = useState<Sel>(people.length ? 0 : "family");
    const detail = useRef<HTMLDivElement>(null);
    // On phones the details sit under the list, so bring them into view.
    const setSel = (s: Sel) => {
        setSelState(s);
        if (window.matchMedia("(max-width: 767px)").matches) requestAnimationFrame(() => detail.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    };
    const h = context.values as Partial<Household>;
    const parishes = familyParishes({ id: "", people } as Household);
    const chosen = typeof sel === "number" ? people[sel] : undefined;

    const setPerson = (i: number, patch: Partial<Person>) =>
        setValue(people.map((p, j) => (j === i ? { ...p, ...patch } : p)));
    const addPerson = () => {
        setValue([...people, { id: "", first: "", last: headOf({ people }).last || "", relation: "", status: "active" }]);
        setSel(people.length);
    };
    const removePerson = (i: number) => {
        const p = people[i];
        const name = [p.first, p.last].filter(Boolean).join(" ") || "this person";
        const extra = p.uid ? " They are linked to a website account." : "";
        if (!window.confirm(`Remove ${name} from the family?${extra} Nothing is saved until you press Save.`)) return;
        setValue(people.filter((_, j) => j !== i));
        setSel(people.length > 1 ? Math.max(0, i - 1) : "family");
    };

    const item = (on: boolean) => "w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2.5 transition-colors "
        + (on ? "bg-primary/[0.08] dark:bg-primary/20" : "hover:bg-black/[0.04] dark:hover:bg-white/[0.05]");
    const errs = showError ? messages(error) : [];
    const heirs = disabled ? [] : headCandidates(people);
    const makeHead = (i: number) => setValue(people.map((p, j) =>
        j === i ? { ...p, relation: "head" as const } : p.relation === "head" ? { ...p, relation: "other" as const } : p));

    return <div className="flex flex-col md:flex-row rounded-xl border border-black/[0.08] dark:border-white/[0.08] overflow-hidden my-2">
        <nav aria-label="Family and people" className="md:w-60 shrink-0 bg-black/[0.02] dark:bg-white/[0.03] border-b md:border-b-0 md:border-r border-black/[0.08] dark:border-white/[0.08] p-2.5">
            <div className="flex flex-wrap gap-1.5 px-2 pt-1 pb-3">
                <span className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium border border-black/[0.1] dark:border-white/[0.12]">
                    {statName(headOf({ people }).status)}
                </span>
                {(["SMC", "AMC"] as const).map(k => <span key={k} className={"inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium "
                    + (parishes[k] ? "bg-primary/10 text-primary dark:bg-primary/20 dark:text-primary-light" : "text-text-disabled dark:text-text-disabled-dark")}>{k}</span>)}
            </div>
            <div className={section + " px-2 !mt-1 !mb-1.5"}>FAMILY</div>
            <button type="button" className={item(sel === "family")} onClick={() => setSel("family")}>
                <span aria-hidden className="w-8 text-center text-base">⌂</span>
                <span className="min-w-0">
                    <span className="block text-[13px] font-medium">Address & settings</span>
                    <span className={"block text-[12px] truncate " + muted}>{[h.street, h.city].filter(Boolean).join(", ") || "No address"}</span>
                </span>
            </button>
            <div className={section + " px-2 !mt-4 !mb-1.5"}>PEOPLE ({people.length})</div>
            {people.map((p, i) => {
                const kid = p.relation !== "head" && p.relation !== "spouse" && (age(p.dob) ?? 99) < 18;
                return <button type="button" key={p.id || `new-${i}`} className={item(sel === i)} onClick={() => setSel(i)}>
                    <span aria-hidden className={"w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-[11px] font-semibold "
                        + (kid ? "bg-surface-accent-200 text-text-secondary dark:bg-surface-accent-700 dark:text-text-secondary-dark"
                            : "bg-primary/10 text-primary dark:bg-primary/20 dark:text-primary-light")}>{initials(p)}</span>
                    <span className={"min-w-0" + (p.status === "reposed" || p.status === "moved" ? " opacity-60" : "")}>
                        <span className={"block text-[13px] truncate " + (sel === i ? "font-semibold" : "font-medium")}>{p.first || p.last || "New person"}</span>
                        <span className={"block text-[12px] truncate " + muted}>
                            {[relLabel(p), kid && gradeLabel(gradeNum(p)), p.status === "reposed" ? "Reposed" : p.status === "moved" ? "Moved away" : ""].filter(Boolean).join(" · ")}
                        </span>
                    </span>
                </button>;
            })}
            {!disabled && <button type="button" onClick={addPerson} className="px-2.5 py-2 text-[13px] font-medium text-primary hover:underline">+ Add person</button>}
        </nav>
        <div ref={detail} className="flex-1 min-w-0 p-5 md:p-6 scroll-mt-4">
            {errs.length > 0 && <div role="alert" className="mb-5 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/40 dark:border-red-800 px-3 py-2 text-[13px] text-red-800 dark:text-red-300">
                Please fix: {errs.join("; ")}
            </div>}
            {heirs.length > 0 && <div role="status" className="mb-5 rounded-lg border border-primary/30 bg-primary/5 dark:bg-primary/15 px-3 py-3 text-[13px]">
                <Choice name="The head of household has reposed or moved away. Who is the new head?" value=""
                        options={[["", "Choose…"], ...heirs.map((i): [string, string] =>
                            [String(i), [people[i].first, people[i].last].filter(Boolean).join(" ") || "New person"])]}
                        onChange={v => v !== "" && makeHead(Number(v))}/>
            </div>}
            {chosen
                ? <PersonForm key={sel} p={chosen} set={patch => setPerson(sel as number, patch)} onRemove={() => removePerson(sel as number)} disabled={disabled}/>
                : <FamilyForm h={h} set={(k, v) => context.setFieldValue(k, v)} disabled={disabled}/>}
        </div>
    </div>;
}
