import React, { useCallback, useEffect, useState } from "react";
import { useFireCMSContext } from "@firecms/core";
import type { EntityCustomView, EntityCustomViewParams } from "@firecms/core";
import { fullName } from "./helpers";
import { isoDay } from "./people";
import type { PastoralLevels, Person, PersonLevel, Tier } from "./types";
import { COLLECTIONS, TIERS } from "./types";
import { tap } from "./tools/ui";

// Engagement levels live in households/{id}/pastoral/levels, apart from the
// family, so servants never receive them. This tab is added to the family
// view for clergy and admins only, and is the only place that loads the doc.

const living = (p: Person) => p.status !== "reposed" && p.status !== "moved";

function LevelsPanel({ entity }: EntityCustomViewParams) {
    const { dataSource, snackbarController } = useFireCMSContext();
    const [levels, setLevels] = useState<PastoralLevels["people"] | null>(null);
    const [failed, setFailed] = useState(false);
    const [saving, setSaving] = useState<string | null>(null);

    const householdId = entity?.id;
    const path = householdId ? `${COLLECTIONS.households}/${householdId}/pastoral` : null;

    useEffect(() => {
        if (!path) return;
        let live = true;
        dataSource.fetchEntity({ path, entityId: "levels" })
            .then(doc => { if (live) setLevels((doc?.values?.people as PastoralLevels["people"] | undefined) ?? {}); })
            .catch(e => { console.error("Couldn't load engagement levels", e); if (live) setFailed(true); });
        return () => { live = false; };
    }, [dataSource, path]);

    // As the old app did: set the tier, date it today, and add it to the history.
    const setTier = useCallback(async (personId: string, tier: Tier) => {
        if (!path || !levels) return;
        const current = levels[personId];
        if ((current?.tier ?? "") === tier) return;
        const date = isoDay();
        const next: PersonLevel = {
            tier,
            tierDate: date,
            tierHistory: [...(current?.tierHistory ?? []), { tier, date }]
        };
        setSaving(personId);
        try {
            // FireCMS writes with merge, so only this person's entry changes.
            await dataSource.saveEntity({
                path,
                entityId: "levels",
                values: { people: { [personId]: next } },
                status: "existing"
            });
            setLevels({ ...levels, [personId]: next });
        } catch (e) {
            console.error("Couldn't save the engagement level", e);
            snackbarController.open({ type: "error", message: `Couldn't save: ${String(e)}` });
        } finally {
            setSaving(null);
        }
    }, [dataSource, levels, path, snackbarController]);

    if (!entity) return <p className="p-8 text-sm">Save the family first, then set engagement levels here.</p>;
    if (failed) return <p className="p-8 text-sm text-red-600">Couldn't load engagement levels.</p>;
    if (!levels) return <p className="p-8 text-sm">Loading…</p>;

    const people = ((entity.values?.people as Person[] | undefined) ?? []).filter(p => p.id && living(p));

    return (
        <div className="flex flex-col gap-4 p-4 md:p-8 max-w-3xl">
            <p className="text-sm opacity-70">
                Private to clergy and admins. Each change is dated today and kept in the person's history.
                People added to the family appear here once the family is saved.
            </p>
            {people.length === 0 && <p className="text-sm">No living members saved yet.</p>}
            <table className="text-sm">
                <tbody>
                    {people.map(p => {
                        const level = levels[p.id];
                        return (
                            <tr key={p.id} className="border-b border-surface-200">
                                <td className="py-2 pr-4 font-medium">{fullName(p)}</td>
                                <td className="py-2 pr-4">
                                    <select
                                        aria-label={`Engagement level for ${fullName(p)}`}
                                        value={level?.tier ?? ""}
                                        disabled={saving !== null}
                                        onChange={(e) => setTier(p.id, e.target.value as Tier)}
                                        className={"h-9 rounded border border-surface-300 bg-transparent px-2 " + tap}
                                    >
                                        <option value="">Not yet set</option>
                                        {TIERS.map(t => <option key={t} value={t}>{t}</option>)}
                                    </select>
                                </td>
                                <td className="py-2 opacity-70">
                                    {saving === p.id ? "Saving…" : level?.tierDate ? `Since ${level.tierDate}` : ""}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

export const levelsView: EntityCustomView = {
    key: "engagement",
    name: "Engagement",
    Builder: LevelsPanel
};
