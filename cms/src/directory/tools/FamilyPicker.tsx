import React, { useId, useMemo, useRef, useState } from "react";
import type { Household } from "../types";
import { normalize, searchFamilies, searchTextOf } from "../familySearch";
import { addr, famName, headOf } from "../people";
import { tap } from "./ui";

/**
 * Choose a family by typing: matches the family name, anyone's first or last
 * name, nickname or Coptic name (accents and punctuation ignored, partial
 * words fine). Arrow keys and Enter work; Escape closes the list.
 */
export function FamilyPicker({ families, value, onChange, placeholder = "Search for a family…" }: {
    families: Household[]; value: string; onChange: (hid: string) => void; placeholder?: string;
}) {
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const listId = useId();
    const input = useRef<HTMLInputElement>(null);

    const index = useMemo(() => families.map(h => ({ id: h.id, text: searchTextOf(h) + " " + normalize(h.street || ""), family: normalize(famName(h)) })), [families]);
    const byId = useMemo(() => new Map(families.map(h => [h.id, h])), [families]);
    const chosen = byId.get(value);
    const results = useMemo(() => (query.trim() ? searchFamilies(index, query, 8) : []).map(id => byId.get(id)!).filter(Boolean), [index, query, byId]);

    const choose = (h: Household) => { onChange(h.id); setQuery(""); setOpen(false); input.current?.blur(); };

    return <div className="relative w-full sm:w-96">
        <input
            ref={input}
            role="combobox"
            aria-expanded={open && results.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-label="Family"
            className={"w-full rounded-lg border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 " + tap}
            placeholder={chosen ? `${famName(chosen)} family — type to change` : placeholder}
            value={query}
            onChange={e => { setQuery(e.target.value); setOpen(true); setActive(0); }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={e => {
                if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, results.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
                else if (e.key === "Enter" && results[active]) { e.preventDefault(); choose(results[active]); }
                else if (e.key === "Escape") setOpen(false);
            }}
        />
        {open && query.trim() && <ul id={listId} role="listbox"
            className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-lg">
            {results.length === 0 && <li className="px-3 py-2 text-sm text-surface-500">No family matches “{query}”.</li>}
            {results.map((h, i) => {
                const head = headOf(h);
                return <li key={h.id} role="option" aria-selected={i === active}
                    onMouseDown={e => { e.preventDefault(); choose(h); }}
                    onMouseEnter={() => setActive(i)}
                    className={"cursor-pointer px-3 py-2 " + tap + (i === active ? " bg-primary/10" : "")}>
                    <div className="text-sm font-medium">{famName(h)} family <span className="font-normal text-surface-500">· {head.first}</span></div>
                    <div className="text-xs text-surface-500 truncate">{addr(h) || "No address"}</div>
                </li>;
            })}
        </ul>}
    </div>;
}
