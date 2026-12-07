/**
 * Families on a map, and the families near a chosen one.
 *
 * The map is Leaflet with OpenStreetMap's standard tiles: free, no key. Per
 * the OSM tile usage policy (https://operations.osmfoundation.org/policies/tiles/)
 * we show the attribution, use the plain tile.openstreetmap.org URL, don't
 * prefetch or bulk-download tiles, and stop at zoom 19. A parish's handful of
 * users is well within it; if use ever grows, switch to a paid or self-hosted
 * tile server.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Household } from "../types";
import { COLLECTIONS } from "../types";
import { hasLocation, nearby, onMap, placeOf, zipCenter, zipLL } from "../geo";
import { addr, esc, famLabel, famName, headOf, isoDay, live, PARISHES, parishMatch } from "../people";
import { livingIds } from "../sublists";
import { patchHousehold, saveSublist, useLive, useMe } from "./data";
import { Btn, Empty, inputClass, Note, Page, Panel, phoneFull, StackLabel, stackOnSmall, tap, useRun } from "./ui";

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = "&copy; <a href=\"https://www.openstreetmap.org/copyright\" target=\"_blank\" rel=\"noopener\">OpenStreetMap</a> contributors";
const START: L.LatLngTuple = [42.0, -88.05];

export function MapView({ clergy }: { clergy: boolean }) {
    const households = useLive<Household>(COLLECTIONS.households);
    const me = useMe();
    const run = useRun();
    const [parish, setParish] = useState("");
    const [center, setCenter] = useState("");
    const [within, setWithin] = useState("4");

    const shown = useMemo(() => households.docs.filter(onMap)
        .filter(h => !parish || (h.people || []).some(p => live(p) && parishMatch(p, parish))), [households.docs, parish]);
    const placed = useMemo(() => shown.map(h => ({ h, at: placeOf(h) })), [shown]);
    const noPlace = placed.filter(x => !x.at).map(x => x.h);
    const approx = placed.filter(x => x.at?.approx).length;
    // Families with a recognized ZIP but no saved coordinates: their ZIP position can be saved.
    const fillable = useMemo(() => households.docs.filter(h => onMap(h) && !hasLocation(h) && zipCenter(h.zip)), [households.docs]);

    const fillFromZip = () => run(async () => {
        for (const h of fillable) await patchHousehold(h.id, me.email, cur => {
            if (hasLocation(cur)) return null;
            const ll = zipLL(cur.zip);
            return ll.lat === null ? null : { lat: ll.lat, lng: ll.lng, geoPrecision: "zip" };
        });
    }, "Map positions saved from ZIP codes");

    return <Page title="Map" sub={households.loading ? "Loading…" :
        `${placed.length - noPlace.length} households on the map${approx ? `, ${approx} placed by ZIP code only` : ""}.`}>
        {households.error && <Empty>Couldn’t load the directory: {households.error}</Empty>}
        <div className="flex flex-wrap gap-2 items-center">
            <select className={inputClass + " " + phoneFull} value={parish} onChange={e => setParish(e.target.value)} aria-label="Sunday church">
                <option value="">Any Sunday church</option>
                {PARISHES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                <option value="unset">Sunday church not set</option>
            </select>
            {fillable.length > 0 && <Btn ghost onClick={fillFromZip}>
                Save ZIP code positions for {fillable.length} famil{fillable.length === 1 ? "y" : "ies"}</Btn>}
        </div>
        <FamilyMap placed={placed} onNearby={setCenter}/>
        <div className="flex gap-4 text-sm items-center">
            <span className="flex items-center gap-1"><Dot/>Home</span>
            <span className="flex items-center gap-1"><Dot hollow/>ZIP code only</span>
        </div>
        {noPlace.length > 0 && <Note>Not on the map (no address or unknown ZIP): {noPlace.map(famName).join(", ")}.</Note>}
        <Nearby households={households.docs} center={center} setCenter={setCenter} within={within} setWithin={setWithin} clergy={clergy}/>
    </Page>;
}

const Dot = ({ hollow }: { hollow?: boolean }) =>
    <span className="inline-block w-3 h-3 rounded-full border-2 border-[#8a1c1c]" style={{ background: hollow ? "transparent" : "#8a1c1c" }}/>;

function FamilyMap({ placed, onNearby }: {
    placed: { h: Household; at: ReturnType<typeof placeOf> }[]; onNearby: (hid: string) => void;
}) {
    const el = useRef<HTMLDivElement>(null);
    const map = useRef<L.Map | null>(null);
    const layer = useRef<L.LayerGroup | null>(null);
    const fitted = useRef(false);
    const nearbyRef = useRef(onNearby);
    nearbyRef.current = onNearby;

    useEffect(() => {
        if (!el.current) return;
        const m = L.map(el.current, { center: START, zoom: 10 });
        L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(m);
        layer.current = L.layerGroup().addTo(m);
        map.current = m;
        return () => { m.remove(); map.current = null; layer.current = null; fitted.current = false; };
    }, []);

    useEffect(() => {
        const m = map.current, g = layer.current;
        if (!m || !g) return;
        g.clearLayers();
        const pts: L.LatLngTuple[] = [];
        for (const { h, at } of placed) {
            if (!at) continue;
            pts.push([at.lat, at.lng]);
            const ps = (h.people || []).filter(live);
            const box = document.createElement("div");
            box.innerHTML = "<b>" + esc(famName(h)) + " family</b><br>" + esc(addr(h) || "No street address")
                + (at.approx ? "<br><i>Placed by ZIP code only</i>" : "")
                + "<br>" + esc(ps.map(p => p.first).join(", ")) + "<br>";
            const b = document.createElement("button");
            b.textContent = "Show nearby families";
            b.style.textDecoration = "underline";
            b.onclick = () => { nearbyRef.current(h.id); document.getElementById("nearby")?.scrollIntoView({ behavior: "smooth" }); };
            box.appendChild(b);
            L.circleMarker([at.lat, at.lng], {
                radius: 7, color: "#8a1c1c", weight: 2, fillColor: "#8a1c1c", fillOpacity: at.approx ? 0 : 0.8,
                dashArray: at.approx ? "3" : undefined
            }).bindPopup(box).bindTooltip(famName(h)).addTo(g);
        }
        if (!fitted.current && pts.length) {
            m.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 13 });
            fitted.current = true;
        }
    }, [placed]);

    return <div ref={el} className="w-full rounded-lg overflow-hidden border border-surface-200 dark:border-surface-700 relative z-0 isolate"
                style={{ height: 520 }} role="region" aria-label="Map of parish households"/>;
}

function Nearby({ households, center, setCenter, within, setWithin, clergy }: {
    households: Household[]; center: string; setCenter: (s: string) => void; within: string; setWithin: (s: string) => void; clergy: boolean;
}) {
    const run = useRun();
    const families = useMemo(() => households.filter(onMap).sort((a, b) => famLabel(a).localeCompare(famLabel(b))), [households]);
    const c = households.find(h => h.id === center);
    const mi = Math.max(0.5, Number(within) || 4);
    const r = useMemo(() => c ? nearby(c, households, mi) : null, [c, households, mi]);

    const saveAsSublist = () => {
        if (!c || !r) return;
        const name = window.prompt("Name for this sublist:", "Near the " + famName(c) + " family");
        if (!name?.trim()) return;
        run(() => saveSublist({ name: name.trim(), type: "static", filter: {}, memberIds: livingIds(r.near.map(x => x.h)), archived: false, created: isoDay() }),
            "Sublist saved");
    };

    return <Panel title={<span id="nearby">Nearby families</span>}>
        <Note>Straight-line distance from a chosen family. Ten minutes by car is roughly 4 miles. Use Directions for the real drive time.</Note>
        <div className="flex flex-wrap gap-2 items-center">
            <select className={inputClass + " max-w-96 " + phoneFull} value={center} onChange={e => setCenter(e.target.value)} aria-label="Family">
                <option value="">Choose a family…</option>
                {families.map(h => <option key={h.id} value={h.id}>{famLabel(h)}</option>)}
            </select>
            <label className="text-sm flex items-center gap-1">Within
                <input className={inputClass + " w-20"} type="number" min="0.5" step="0.5" value={within} onChange={e => setWithin(e.target.value)}/>
                miles</label>
            {clergy && r && r.near.length > 0 && <Btn ghost onClick={saveAsSublist}>Save as a sublist</Btn>}
        </div>
        {c && r && <>
            {!placeOf(c) && <Note className="text-red-600">This family has no address or known ZIP code, so distances can’t be measured.</Note>}
            <b>{r.near.length} families within {mi} miles of the {famName(c)} family</b>
            {r.near.length ? <div className="overflow-x-auto"><table className={"w-full text-sm " + stackOnSmall}>
                <thead><tr className="text-left"><th className="p-1">Family</th><th className="p-1">Address</th><th className="p-1">Distance</th><th className="p-1">Members</th><th/></tr></thead>
                <tbody>{r.near.map(({ h, d }) => <tr key={h.id} className="border-t border-surface-200 dark:border-surface-700">
                    <td className="p-1">{famName(h)}, {headOf(h).first}</td>
                    <td className="p-1">{addr(h)}{!hasLocation(h) ? " (ZIP only)" : ""}</td>
                    <td className="p-1"><StackLabel>Distance</StackLabel>{d.toFixed(1)} mi</td>
                    <td className="p-1"><StackLabel>Members</StackLabel>{(h.people || []).filter(live).length}</td>
                    <td className="p-1"><a className={"text-primary underline pointer-coarse:inline-flex pointer-coarse:items-center " + tap} target="_blank" rel="noopener noreferrer"
                                           href={"https://www.google.com/maps/dir/?api=1&origin=" + encodeURIComponent(addr(c)) + "&destination=" + encodeURIComponent(addr(h))}>Directions</a></td>
                </tr>)}</tbody>
            </table></div> : <Note>No families in that range. Try a larger distance.</Note>}
            {r.missing > 0 && <Note>{r.missing} families have no address or known ZIP code and are not included.</Note>}
        </>}
    </Panel>;
}
