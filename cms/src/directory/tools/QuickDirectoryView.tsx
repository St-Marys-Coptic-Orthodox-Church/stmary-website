/**
 * Quick directory: a phone-first page to look someone up fast. One search box, family cards
 * that open to the people in them, and call, text and email buttons. It reads the same
 * families as the Families page, so it shows nothing more than that page does, and an unlisted
 * family's address (city included) stays withheld.
 */
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { Household, Person } from "../types";
import { COLLECTIONS } from "../types";
import { bdayText, famName, fmtPhone, relLabel } from "../people";
import { buildQuickIndex, dialOf, orderMembers, quickSearch, type QuickEntry } from "../quickSearch";
import { useLive } from "./data";

const text = "text-text-primary dark:text-text-primary-dark";
const muted = "text-text-secondary dark:text-text-secondary-dark";
const line = "border-black/[0.12] dark:border-white/[0.12]";
const card = `rounded-xl border ${line} bg-surface-accent-50 dark:bg-surface-800 overflow-hidden`;
const action = "flex-1 min-w-[96px] min-h-12 inline-flex items-center justify-center rounded-lg border px-3 text-base font-medium no-underline active:opacity-70";
const primaryAction = `${action} border-primary bg-primary text-white`;
const quietAction = `${action} border-primary text-primary dark:text-primary-light`;

/**
 * Lets "Add to Home Screen" on an iPhone open this page like an app, with its own name. Added
 * while the page is open and put back when it closes. The page's icon, manifest and index.html
 * are outside what this change may edit, so the icon is whatever iOS picks.
 */
function useHomeScreenMeta(title: string) {
    useEffect(() => {
        const added: HTMLMetaElement[] = [];
        const replaced: [HTMLMetaElement, string][] = [];
        const set = (name: string, content: string) => {
            let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
            if (el) { replaced.push([el, el.content]); el.content = content; return; }
            el = document.createElement("meta");
            el.name = name;
            el.content = content;
            document.head.appendChild(el);
            added.push(el);
        };
        set("apple-mobile-web-app-capable", "yes");
        set("mobile-web-app-capable", "yes");
        set("apple-mobile-web-app-title", title);
        set("apple-mobile-web-app-status-bar-style", "default");
        return () => {
            added.forEach(el => el.remove());
            replaced.forEach(([el, content]) => { el.content = content; });
        };
    }, [title]);
}

function Member({ p }: { p: Person }) {
    const name = [p.first, p.nickname ? `(${p.nickname})` : "", p.last].filter(Boolean).join(" ") || "Unnamed";
    const bday = bdayText(p);
    const phone = (p.phone || "").trim();
    const email = (p.email || "").trim();
    return <li className={`px-4 py-3 flex flex-col gap-2 border-t ${line}${p.status === "moved" ? " opacity-60" : ""}`}>
        <div className="min-w-0">
            <div className={`text-base font-medium break-words ${text}`}>{name}</div>
            <div className={`text-sm ${muted}`}>
                {[relLabel(p), bday && `Birthday ${bday}`, p.status === "moved" && "Moved away"].filter(Boolean).join(" · ")}
            </div>
            {phone && <div className={`text-base ${text}`}>{fmtPhone(phone)}</div>}
            {email && <div className={`text-sm break-all ${muted}`}>{email}</div>}
        </div>
        {(phone || email) && <div className="flex flex-wrap gap-2">
            {phone && <a href={`tel:${dialOf(phone)}`} className={primaryAction}>Call</a>}
            {phone && <a href={`sms:${dialOf(phone)}`} className={quietAction}>Text</a>}
            {email && <a href={`mailto:${email}`} className={quietAction}>Email</a>}
        </div>}
    </li>;
}

function FamilyCard({ e, open, onToggle }: { e: QuickEntry; open: boolean; onToggle: () => void }) {
    const h: Household = e.h;
    const where = h.unlisted ? "Address withheld" : (h.city || "").trim() || "No city";
    return <article className={card}>
        <button type="button" aria-expanded={open} onClick={onToggle}
                className="w-full min-h-16 px-4 py-3 flex items-center justify-between gap-3 text-left">
            <span className="min-w-0">
                <span className={`block text-lg font-medium truncate ${text}`}>{famName(h)} family</span>
                <span className={`block text-sm truncate ${muted}`}>{where}</span>
            </span>
            <span aria-hidden className={`shrink-0 text-xl ${muted}`}>{open ? "▴" : "▾"}</span>
        </button>
        {open && (e.people.length
            ? <ul className="flex flex-col">{orderMembers(e.people).map(p => <Member key={p.id} p={p}/>)}</ul>
            : <p className={`px-4 py-3 text-sm border-t ${line} ${muted}`}>No one listed</p>)}
    </article>;
}

export function QuickDirectoryView() {
    useHomeScreenMeta("Quick directory");
    const { docs, loading, error } = useLive<Household>(COLLECTIONS.households);
    const [q, setQ] = useState("");
    const [toggled, setToggled] = useState<Record<string, boolean>>({});
    const inputRef = useRef<HTMLInputElement>(null);
    const dq = useDeferredValue(q);

    useEffect(() => { inputRef.current?.focus(); }, []);

    const index = useMemo(() => buildQuickIndex(docs), [docs]);
    const { entries, total } = useMemo(() => quickSearch(index, dq), [index, dq]);
    const searching = dq.trim().length > 0;

    return <div className="w-full max-w-2xl mx-auto p-3 pb-24 flex flex-col gap-3">
        <input ref={inputRef} autoFocus type="search" inputMode="search" enterKeyHint="search"
               autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
               value={q} onChange={ev => setQ(ev.target.value)}
               placeholder="Name, nickname, phone or city" aria-label="Search the directory"
               className={`w-full min-h-14 rounded-xl border ${line} bg-surface-accent-50 dark:bg-surface-900 px-4 text-base ${text}`}/>
        <div role="status" aria-live="polite" className="flex flex-col gap-3">
            {error && <div className={`${card} p-4 text-base ${text}`}>Couldn’t load the directory: {error}. Check your connection and reload the page.</div>}
            {!error && loading && <div className={`${card} p-4 text-base ${muted}`}>Loading the directory…</div>}
            {!error && !loading && !searching && <p className={`px-1 text-sm ${muted}`}>Type a name, nickname, phone number or city. Phone numbers need at least 3 digits.</p>}
            {!error && !loading && searching && !entries.length && <div className={`${card} p-4 text-base ${muted}`}>No families match “{dq.trim()}”.</div>}
        </div>
        {!error && !loading && entries.map(e => <FamilyCard key={e.h.id} e={e}
            open={toggled[e.h.id] ?? entries.length === 1}
            onToggle={() => setToggled(t => ({ ...t, [e.h.id]: !(t[e.h.id] ?? entries.length === 1) }))}/>)}
        {!error && !loading && total > entries.length && <p className={`px-1 text-sm ${muted}`}>Showing the first {entries.length} of {total}. Type more to narrow it down.</p>}
    </div>;
}
