/**
 * Phone list, export and import. Everyone on the directory can print the
 * phone list and import families directly; exports and sending an import to
 * the intake queue are for clergy and admins.
 */
import React, { useMemo, useState } from "react";
import type { Household } from "../types";
import { COLLECTIONS } from "../types";
import { dirRows, type ImportFamily, importHousehold, importIntake, importParse, templateCSV, toCSV } from "../csv";
import { findMatch } from "../matching";
import { addr, famName, fullName, isoDay } from "../people";
import { phoneListBody, phoneListHTML } from "../sublists";
import { createHousehold, createIntake, loadBackup, useLive, useMe } from "./data";
import { Btn, download, Empty, inputClass, Note, Page, Panel, printPage, tap, useNotify, useRun } from "./ui";

export function DataView({ clergy }: { clergy: boolean }) {
    const households = useLive<Household>(COLLECTIONS.households);
    return <Page title={clergy ? "Phone list, import and export" : "Phone list and import"}
                 sub="Print a phone list, bring in families from a spreadsheet, or back everything up.">
        {households.error && <Empty>Couldn’t load the directory: {households.error}</Empty>}
        <PhoneList households={households.docs} loading={households.loading}/>
        {clergy && <Export households={households.docs}/>}
        <Import households={households.docs} clergy={clergy}/>
    </Page>;
}

function PhoneList({ households, loading }: { households: Household[]; loading: boolean }) {
    const notify = useNotify();
    const [show, setShow] = useState(false);
    return <Panel title="Printable phone list">
        <Note>Living members only. Unlisted addresses are withheld. Engagement tiers and visit notes are never included.</Note>
        <div className="flex flex-wrap gap-2">
            <Btn disabled={loading} onClick={() => { if (!printPage(phoneListHTML(households))) notify("Allow pop-ups to print, or use Download page.", true); }}>Print</Btn>
            <Btn ghost disabled={loading} onClick={() => download("phone-list.html", phoneListHTML(households), "text/html")}>Download page</Btn>
            <Btn ghost onClick={() => setShow(!show)}>{show ? "Hide preview" : "Preview"}</Btn>
        </div>
        {/* phoneListBody escapes every value it prints. */}
        {show && <div className="text-sm [&_.plist]:md:columns-2 [&_.fam]:mb-3 [&_.fam]:break-inside-avoid"
                      dangerouslySetInnerHTML={{ __html: phoneListBody(households) }}/>}
    </Panel>;
}

function Export({ households }: { households: Household[] }) {
    const run = useRun();
    const [progress, setProgress] = useState("");
    const backup = () => run(async () => {
        setProgress("Reading…");
        try {
            const data = await loadBackup((done, total) => setProgress(`Reading families ${done} of ${total}…`));
            download("parish-directory-backup-" + isoDay() + ".json", JSON.stringify(data, null, 1), "application/json");
        } finally { setProgress(""); }
    }, "Backup saved");
    return <Panel title="Export">
        <Note>The directory CSV leaves out engagement tiers, visits, and the street address of any unlisted family.
            The full backup includes everything, including visits and engagement levels: keep it somewhere private.</Note>
        <div className="flex flex-wrap gap-2 items-center">
            <Btn onClick={() => download("parish-directory.csv", toCSV(dirRows(households)), "text/csv")}>Directory CSV</Btn>
            <Btn ghost disabled={!!progress} onClick={backup}>Full backup (JSON)</Btn>
            {progress && <Note>{progress}</Note>}
        </div>
    </Panel>;
}

function Import({ households, clergy }: { households: Household[]; clergy: boolean }) {
    const me = useMe();
    const run = useRun();
    const [mode, setMode] = useState<"direct" | "queue">("direct");
    const [fams, setFams] = useState<ImportFamily[] | null>(null);
    const [file, setFile] = useState("");
    const [err, setErr] = useState("");
    const [progress, setProgress] = useState("");
    const [inputKey, setInputKey] = useState(0);
    const matches = useMemo(() => (fams || []).map(f => findMatch({ id: "", household: f, people: f.people }, households)), [fams, households]);

    const read = async (f: File | undefined) => {
        setErr(""); setFams(null); setFile(f?.name || "");
        if (!f) return;
        try {
            const parsed = importParse(await f.text());
            if (!parsed.length) throw new Error("No families found in the file.");
            setFams(parsed);
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    };
    const reset = () => { setFams(null); setFile(""); setErr(""); setInputKey(k => k + 1); };

    const queue = clergy && mode === "queue";
    const save = () => fams && run(async () => {
        const receivedAt = new Date().toISOString();
        let n = 0;
        try {
            for (const f of fams) {
                if (queue) await createIntake(importIntake(f, receivedAt));
                else await createHousehold(importHousehold(f), me.email);
                n++;
                setProgress(`Saved ${n} of ${fams.length}…`);
            }
        } catch (e) {
            // Say how far it got, so nobody imports the same families twice.
            throw new Error(`Stopped after ${n} of ${fams.length} families: ${e instanceof Error ? e.message : e}`);
        } finally {
            setProgress("");
        }
        reset();
    }, queue ? "Sent to the intake queue" : "Families added");

    const people = (fams || []).reduce((n, f) => n + f.people.length, 0);
    return <Panel title="Import families from a spreadsheet">
        <Note>Save your spreadsheet as CSV, one row per person. Rows with the same household value, or the same street and ZIP,
            become one family. Map locations are filled in from each family’s ZIP code. Engagement tiers are never imported.</Note>
        <div><Btn ghost onClick={() => download("directory-import-template.csv", templateCSV(), "text/csv")}>Download CSV template</Btn></div>
        {clergy && <div className="flex flex-wrap gap-x-4 text-sm">
            <label className={"flex items-center gap-1 " + tap}><input type="radio" name="imode" checked={mode === "direct"} onChange={() => setMode("direct")}/> Add directly to the directory</label>
            <label className={"flex items-center gap-1 " + tap}><input type="radio" name="imode" checked={mode === "queue"} onChange={() => setMode("queue")}/> Send to the intake queue for review</label>
        </div>}
        <input key={inputKey} type="file" accept=".csv,text/csv" className={inputClass} aria-label="CSV file"
               onChange={e => read(e.target.files?.[0])}/>
        {err && <Note className="text-red-600">{err}</Note>}
        {fams && <>
            <b>{file}: {fams.length} famil{fams.length === 1 ? "y" : "ies"}, {people} {people === 1 ? "person" : "people"}. Check them before saving.</b>
            <div className="overflow-x-auto max-h-96 overflow-y-auto"><table className="w-full text-sm">
                <thead><tr className="text-left"><th className="p-1">Family</th><th className="p-1">Address</th><th className="p-1">People</th><th className="p-1">Already in the directory?</th></tr></thead>
                <tbody>{fams.map((f, i) => <tr key={i} className="border-t border-surface-200 dark:border-surface-700 align-top">
                    <td className="p-1">{famName({ id: "", people: f.people })}{f.unlisted ? " (unlisted)" : ""}</td>
                    <td className="p-1">{addr(f) || <Note>No address</Note>}{f.lat == null ? <Note className="block">Not on the map</Note> : null}</td>
                    <td className="p-1">{f.people.map(p => fullName(p).trim()).join(", ")}</td>
                    <td className="p-1">{matches[i] ? <span className="text-amber-700 dark:text-amber-400">Possible match: the {famName(matches[i]!)} family</span> : ""}</td>
                </tr>)}</tbody>
            </table></div>
            <div className="flex flex-wrap gap-2 items-center">
                <Btn disabled={!!progress} onClick={save}>{queue ? `Send ${fams.length} to the intake queue` : `Add ${fams.length} famil${fams.length === 1 ? "y" : "ies"}`}</Btn>
                <Btn ghost disabled={!!progress} onClick={reset}>Cancel</Btn>
                {progress && <Note>{progress}</Note>}
            </div>
        </>}
    </Panel>;
}
