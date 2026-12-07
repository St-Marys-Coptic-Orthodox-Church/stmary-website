import React, { useEffect, useState } from "react";
import { useFireCMSContext } from "@firecms/core";
import type { FieldProps, PropertyPreviewProps } from "@firecms/core";
import { familyName, headOf } from "./helpers";
import type { Household } from "./types";
import { COLLECTIONS } from "./types";

// A task's family is stored as the household's id (`hid`), a plain string, as
// the old app did and the rules require. These show it by the family's name.

const label = (h: Partial<Household>) =>
    `${familyName(h)}, ${headOf(h).first ?? ""} (${h.street || "no address"})`;

/** Picks a family (not archived) and stores its id. */
export function FamilyField({ value, setValue, property, disabled }: FieldProps<string>) {
    const { dataSource } = useFireCMSContext();
    const [families, setFamilies] = useState<{ id: string; label: string }[] | null>(null);

    useEffect(() => {
        let live = true;
        dataSource.fetchCollection({ path: COLLECTIONS.households })
            .then(list => {
                if (!live) return;
                setFamilies(list
                    .filter(e => !e.values?.archived && (e.values?.people ?? []).length)
                    .map(e => ({ id: e.id, label: label(e.values as Household) }))
                    .sort((a, b) => a.label.localeCompare(b.label)));
            })
            .catch(() => { if (live) setFamilies([]); });
        return () => { live = false; };
    }, [dataSource]);

    const known = families?.some(f => f.id === value);

    return (
        <div className="flex flex-col gap-1 py-2">
            <label className="text-sm font-medium">{property.name}</label>
            <select
                aria-label={property.name}
                value={typeof value === "string" ? value : ""}
                disabled={disabled || families === null}
                onChange={(e) => setValue(e.target.value || null)}
                className="h-10 max-w-md rounded border border-surface-300 bg-transparent px-3 text-sm"
            >
                <option value="">{families === null ? "Loading families…" : "No family"}</option>
                {(families ?? []).map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                {value && families && !known && <option value={value}>An archived family</option>}
            </select>
            {property.description && <p className="text-xs opacity-70">{property.description}</p>}
        </div>
    );
}

/** Shows a family id as "Gerges family" in the tasks list. */
export function FamilyPreview({ value }: PropertyPreviewProps<string>) {
    const { dataSource } = useFireCMSContext();
    const [name, setName] = useState<string | null>(null);

    useEffect(() => {
        if (!value) return;
        let live = true;
        dataSource.fetchEntity({ path: COLLECTIONS.households, entityId: value })
            .then(e => { if (live) setName(e?.values ? `${familyName(e.values as Household)} family` : "Family not found"); })
            .catch(() => { if (live) setName("Family not found"); });
        return () => { live = false; };
    }, [dataSource, value]);

    if (!value) return null;
    return <span>{name ?? "…"}</span>;
}
