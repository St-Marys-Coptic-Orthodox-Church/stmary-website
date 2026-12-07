import React, { useEffect, useState } from "react";
import { useFireCMSContext } from "@firecms/core";
import type { FieldProps } from "@firecms/core";
import { fullName } from "./helpers";
import type { Person } from "./types";
import { COLLECTIONS } from "./types";

/**
 * Picks one person from the family a visit belongs to, and stores their id.
 * The family is the parent of the visits sub-collection: households/{id}/visits.
 */
export function PersonField({ value, setValue, property, context, disabled }: FieldProps<string>) {
    const { dataSource } = useFireCMSContext();
    const [people, setPeople] = useState<Person[] | null>(null);

    const segments = (context.path ?? "").split("/");
    const householdId = segments[0] === COLLECTIONS.households ? segments[1] : undefined;

    useEffect(() => {
        if (!householdId) return;
        let live = true;
        dataSource.fetchEntity({ path: COLLECTIONS.households, entityId: householdId })
            .then(entity => { if (live) setPeople((entity?.values?.people as Person[] | undefined) ?? []); })
            .catch(() => { if (live) setPeople([]); });
        return () => { live = false; };
    }, [dataSource, householdId]);

    const known = people?.some(p => p.id === value);

    return (
        <div className="flex flex-col gap-1 py-2">
            <label className="text-sm font-medium">{property.name}</label>
            <select
                aria-label={property.name}
                value={typeof value === "string" ? value : ""}
                disabled={disabled || people === null}
                onChange={(e) => setValue(e.target.value || null)}
                className="h-10 max-w-md rounded border border-surface-300 bg-transparent px-3 text-sm"
            >
                <option value="">The whole family</option>
                {(people ?? []).map(p => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
                {value && people && !known && <option value={value}>Someone no longer in the family</option>}
            </select>
            {property.description && <p className="text-xs opacity-70">{property.description}</p>}
        </div>
    );
}
