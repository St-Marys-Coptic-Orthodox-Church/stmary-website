import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useSnackbarController } from "@firecms/core";
import type { EntityCustomView, EntityCustomViewParams } from "@firecms/core";
import { Alert, Button, Chip, Typography } from "@firecms/ui";
import { doc, getFirestore, onSnapshot } from "firebase/firestore";
import { fullName } from "./helpers";
import { familyAccounts, MEMBER_ACTIVITY_PATH } from "./memberActivity";
import type { Household } from "./types";
import { COLLECTIONS } from "./types";
import { useClergy } from "./useClergy";
import { useViewUrl } from "./pastoralUi";
import { phoneFull, StackLabel, stackOnSmall, tap } from "./tools/ui";

// Who in this family has a website account, and who the account holder
// (owner) is. Added to the family view for clergy and admins only. The
// household is read live, so a transfer, or a link made on the website, shows
// at once; the transfer itself goes through the website's clergy endpoint.

function AccountsPanel({ entity }: EntityCustomViewParams) {
    const clergy = useClergy();
    const snackbar = useSnackbarController();
    const activityUrl = useViewUrl(MEMBER_ACTIVITY_PATH);
    const householdId = entity?.id;
    const [household, setHousehold] = useState<Household | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [to, setTo] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!householdId) return;
        return onSnapshot(doc(getFirestore(), COLLECTIONS.households, householdId),
            snap => { setHousehold(snap.exists() ? { ...(snap.data() as Household), id: snap.id } : null); setLoadError(null); },
            err => setLoadError(err.message));
    }, [householdId]);

    if (!entity) return <p className="p-8 text-sm">Save the family first.</p>;
    if (loadError) return <p className="p-8 text-sm text-red-600">Couldn't load the family: {loadError}</p>;
    if (!household) return <p className="p-8 text-sm">Loading…</p>;

    const accounts = familyAccounts(household);
    const target = accounts.candidates.find(p => p.id === to);

    async function transfer() {
        if (!target || !householdId) return;
        if (!window.confirm(`Make ${fullName(target)} the family's account holder on the website?`)) return;
        setSaving(true);
        setError(null);
        try {
            await clergy({ transfer: { hid: householdId, personId: target.id } });
            snackbar.open({ type: "success", message: `${fullName(target)} is now the account holder.` });
            setTo("");
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            setError(message);
            snackbar.open({ type: "error", message });
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="flex flex-col gap-4 p-4 md:p-8 max-w-3xl">
            <Typography variant="body2" color="secondary">
                Private to clergy and admins. People link their website account when they sign in on the website. The account
                holder manages the family there: the address, people without an account, invites and requests.
                Undo a link on the <Link className="text-primary hover:underline" to={activityUrl}>Member activity</Link> page.
            </Typography>

            <div className="text-sm">
                <span className="font-medium">Account holder: </span>
                {accounts.owner
                    ? fullName(accounts.owner)
                    : <span className="opacity-70">
                        None{accounts.ownerGone ? " (the last one's account is no longer linked)" : ""}.
                        {" "}Requests for this family come to clergy, on the Member activity page.
                    </span>}
            </div>

            {accounts.linked.length === 0
                ? <p className="text-sm opacity-70">Nobody in this family has linked a website account yet.</p>
                : <table className={"text-sm " + stackOnSmall}>
                    <thead>
                        <tr className="text-left border-b border-surface-200">
                            <th className="py-2 pr-4 font-medium">Person</th>
                            <th className="py-2 pr-4 font-medium">Email on file</th>
                            <th className="py-2 font-medium"/>
                        </tr>
                    </thead>
                    <tbody>
                        {accounts.linked.map(({ person, owner }) => <tr key={person.id} className="border-b border-surface-200 max-lg:px-0!">
                            <td className="py-2 pr-4">{fullName(person)}</td>
                            <td className="py-2 pr-4 opacity-80 max-lg:break-all">{person.email && <StackLabel>Email on file</StackLabel>}{person.email || ""}</td>
                            <td className="py-2 flex gap-2 max-lg:empty:hidden">
                                {owner && <Chip size="small" colorScheme="blueLighter">Account holder</Chip>}
                                {person.status === "moved" && <Chip size="small" colorScheme="grayLighter">Moved away</Chip>}
                                {person.status === "reposed" && <Chip size="small" colorScheme="grayLighter">Reposed</Chip>}
                            </td>
                        </tr>)}
                    </tbody>
                </table>}

            <div className="flex flex-col gap-2">
                <Typography variant="subtitle2">Transfer ownership</Typography>
                {accounts.candidates.length === 0
                    ? <p className="text-sm opacity-70">
                        {household.archived
                            ? "This family is archived."
                            : "No other current member has a website account to pass it to."}
                    </p>
                    : <div className="flex flex-wrap items-center gap-2">
                        <select aria-label="New account holder" value={to} disabled={saving}
                                onChange={e => setTo(e.target.value)}
                                className={"h-9 rounded border border-surface-300 bg-transparent px-2 text-sm " + tap + " " + phoneFull}>
                            <option value="">Choose a linked member…</option>
                            {accounts.candidates.map(p => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
                        </select>
                        <Button size="small" className={tap} disabled={!target || saving} onClick={transfer}>
                            {saving ? "Transferring…" : "Transfer ownership"}
                        </Button>
                    </div>}
                <Typography variant="caption" color="secondary">
                    For when the account holder moved away, reposed, or stopped responding. The old account holder stays
                    linked as a regular member.
                </Typography>
                {error && <Alert color="error" onDismiss={() => setError(null)}>Couldn't transfer ownership: {error}</Alert>}
            </div>
        </div>
    );
}

export const accountsView: EntityCustomView = {
    key: "website-accounts",
    name: "Website accounts",
    Builder: AccountsPanel
};
