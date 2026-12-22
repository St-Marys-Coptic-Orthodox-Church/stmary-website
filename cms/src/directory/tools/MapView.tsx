/**
 * Families on a map, and the families near a chosen one.
 *
 * The map is MapLibre GL with OpenFreeMap's "positron" style: vector maps, so
 * zooming is smooth and labels stay sharp. OpenFreeMap is free with no key or
 * account (https://openfreemap.org); the attribution stays on the map. Nearby
 * homes are grouped into numbered clusters that split apart as you zoom in.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre works out its worker's address at run time, which Vite can't see,
// so the file would be missing from the build. Hand Vite's copy to MapLibre.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { FamilyPicker } from "./FamilyPicker";
import type { Household } from "../types";
import { COLLECTIONS } from "../types";
import { closestTo, hasLocation, nearby, onMap, placeOf, zipCenter, zipLL } from "../geo";
import { esc, famLabel, famName, headOf, isoDay, live, PARISHES, parishMatch } from "../people";
import { findPlace, mapAddress, type PlaceHit } from "../placeSearch";
import { livingIds } from "../sublists";
import { patchHousehold, saveSublist, useLive, useMe } from "./data";
import { Btn, Empty, inputClass, Note, Page, Panel, phoneFull, StackLabel, stackOnSmall, tap, useRun } from "./ui";

const STYLE = "https://tiles.openfreemap.org/styles/positron";
const START: [number, number] = [-88.05, 42.0]; // [lng, lat], around Palatine
const ACCENT = "#8a1c1c";
const MILES = [1, 2, 4, 8, 15];
const PLACE = "#1d4ed8";
const COUNTS = [5, 10, 20];
maplibregl.setWorkerUrl(workerUrl);

/** MapLibre needs WebGL2; nearly every current browser has it, but not all. */
const canDrawMap = () => {
    try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; }
};

export function MapView({ clergy }: { clergy: boolean }) {
    const households = useLive<Household>(COLLECTIONS.households);
    const me = useMe();
    const run = useRun();
    const [parish, setParish] = useState("");
    const [center, setCenter] = useState("");
    const [within, setWithin] = useState("4");
    const [place, setPlace] = useState<PlaceHit | null>(null);
    const [focus, setFocus] = useState<{ hid: string; n: number } | null>(null);
    const focusFamily = (hid: string) => {
        setFocus(f => ({ hid, n: (f?.n ?? 0) + 1 }));
        document.getElementById("family-map")?.scrollIntoView({ behavior: "smooth", block: "center" });
    };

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
        <ClosestToPlace families={households.docs} shown={shown} loading={households.loading} place={place} setPlace={setPlace}
                         onFocus={focusFamily} clergy={clergy}/>
        <div id="family-map"><FamilyMap placed={placed} onNearby={setCenter} place={place} focus={focus}/></div>
        <div className="flex gap-4 text-sm items-center">
            <span className="flex items-center gap-1"><Dot/>Home</span>
            <span className="flex items-center gap-1"><Dot hollow/>ZIP code only</span>
            {place && <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rotate-45 border-2 border-white"
                style={{ background: PLACE }}/>Searched place</span>}
        </div>
        {noPlace.length > 0 && <Note>Not on the map (no address or unknown ZIP): {noPlace.map(famName).join(", ")}.</Note>}
        <Nearby households={households.docs} center={center} setCenter={setCenter} within={within} setWithin={setWithin} clergy={clergy}/>
    </Page>;
}

const Dot = ({ hollow }: { hollow?: boolean }) =>
    <span className="inline-block w-3 h-3 rounded-full border-2 border-[#8a1c1c]" style={{ background: hollow ? "transparent" : "#8a1c1c" }}/>;

function FamilyMap({ placed, onNearby, place, focus }: {
    placed: { h: Household; at: ReturnType<typeof placeOf> }[]; onNearby: (hid: string) => void;
    place: PlaceHit | null; focus: { hid: string; n: number } | null;
}) {
    const el = useRef<HTMLDivElement>(null);
    const map = useRef<maplibregl.Map | null>(null);
    const ready = useRef(false);
    const fitted = useRef(false);
    const byId = useRef(new Map<string, Household>());
    const nearbyRef = useRef(onNearby);
    nearbyRef.current = onNearby;
    const marker = useRef<maplibregl.Marker | null>(null);
    const placedRef = useRef(placed);
    placedRef.current = placed;
    const openPopup = useRef<(h: Household, at: [number, number], approx: boolean) => void>(() => {});

    const data = useMemo(() => {
        byId.current = new Map(placed.map(x => [x.h.id, x.h]));
        return {
            type: "FeatureCollection" as const,
            features: placed.filter(x => x.at).map(({ h, at }) => ({
                type: "Feature" as const,
                geometry: { type: "Point" as const, coordinates: [at!.lng, at!.lat] as [number, number] },
                properties: { hid: h.id, name: famName(h), approx: at!.approx ? 1 : 0 }
            }))
        };
    }, [placed]);

    const [drawable] = useState(canDrawMap);

    useEffect(() => {
        if (!el.current || !drawable) return;
        const m = new maplibregl.Map({ container: el.current, style: STYLE, center: START, zoom: 9, attributionControl: { compact: true } });
        m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
        m.addControl(new maplibregl.FullscreenControl(), "top-right");
        m.on("load", () => {
            m.addSource("families", { type: "geojson", data: { type: "FeatureCollection", features: [] }, cluster: true, clusterRadius: 40, clusterMaxZoom: 14 });
            m.addLayer({ id: "clusters", type: "circle", source: "families", filter: ["has", "point_count"],
                paint: { "circle-color": ACCENT, "circle-opacity": 0.85, "circle-stroke-color": "#fff", "circle-stroke-width": 2,
                    "circle-radius": ["step", ["get", "point_count"], 14, 10, 18, 50, 24] } });
            m.addLayer({ id: "cluster-count", type: "symbol", source: "families", filter: ["has", "point_count"],
                layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 12 },
                paint: { "text-color": "#fff" } });
            m.addLayer({ id: "homes", type: "circle", source: "families", filter: ["!", ["has", "point_count"]],
                paint: { "circle-radius": 7, "circle-color": ACCENT, "circle-opacity": ["case", ["==", ["get", "approx"], 1], 0, 0.9],
                    "circle-stroke-color": ["case", ["==", ["get", "approx"], 1], ACCENT, "#fff"], "circle-stroke-width": 2 } });

            m.on("click", "clusters", async e => {
                const f = e.features?.[0];
                if (!f) return;
                const zoom = await (m.getSource("families") as GeoJSONSource).getClusterExpansionZoom(f.properties.cluster_id);
                m.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom });
            });
            m.on("click", "homes", e => {
                const f = e.features?.[0];
                const h = f && byId.current.get(f.properties.hid);
                if (!f || !h) return;
                openPopup.current(h, (f.geometry as GeoJSON.Point).coordinates as [number, number], f.properties.approx === 1);
            });
            openPopup.current = (h, at, approx) => {
                new maplibregl.Popup({ offset: 10, maxWidth: "280px" })
                    .setLngLat(at)
                    .setDOMContent(popup(h, approx, hid => nearbyRef.current(hid)))
                    .addTo(m);
            };
            for (const layer of ["clusters", "homes"]) {
                m.on("mouseenter", layer, () => { m.getCanvas().style.cursor = "pointer"; });
                m.on("mouseleave", layer, () => { m.getCanvas().style.cursor = ""; });
            }
            ready.current = true;
            show(m, latest.current);
        });
        map.current = m;
        return () => { m.remove(); map.current = null; ready.current = false; fitted.current = false; };
    }, [drawable]);

    // The newest families, shown as soon as the map has loaded (or right away after).
    const latest = useRef(data);
    function show(m: maplibregl.Map, d: typeof data) {
        (m.getSource("families") as GeoJSONSource | undefined)?.setData(d);
        const pts = d.features.map(f => f.geometry.coordinates);
        if (!fitted.current && pts.length) {
            const b = new maplibregl.LngLatBounds(pts[0], pts[0]);
            pts.forEach(p => b.extend(p));
            m.fitBounds(b, { padding: 40, maxZoom: 13, duration: 0 });
            fitted.current = true;
        }
    }
    useEffect(() => {
        latest.current = data;
        if (map.current && ready.current) show(map.current, data);
    }, [data]);

    // The searched place: a blue diamond, distinct from the round family dots.
    useEffect(() => {
        const m = map.current;
        marker.current?.remove();
        marker.current = null;
        if (!m || !place) return;
        const pin = document.createElement("div");
        pin.setAttribute("role", "img");
        pin.setAttribute("aria-label", "Searched place: " + place.label);
        pin.title = place.label;
        // MapLibre positions the marker element with its own transform, so the diamond is an inner box.
        const diamond = document.createElement("div");
        diamond.style.cssText = "width:18px;height:18px;background:" + PLACE + ";border:3px solid #fff;"
            + "transform:rotate(45deg);box-shadow:0 0 0 2px " + PLACE + ",0 1px 4px rgba(0,0,0,.4)";
        pin.appendChild(diamond);
        marker.current = new maplibregl.Marker({ element: pin }).setLngLat([place.lng, place.lat]).addTo(m);
        // Show the place and the families nearest to it.
        const near = closestTo(place, placedRef.current.map(x => x.h), 10).near;
        const ids = new Set(near.map(x => x.h.id));
        const b = new maplibregl.LngLatBounds([place.lng, place.lat], [place.lng, place.lat]);
        for (const x of placedRef.current) if (x.at && ids.has(x.h.id)) b.extend([x.at.lng, x.at.lat]);
        m.fitBounds(b, { padding: 50, maxZoom: 13, duration: 600 });
        fitted.current = true;
    }, [place, drawable]);

    // A family picked from the closest-families list: center on it and open its card.
    useEffect(() => {
        const m = map.current;
        if (!m || !focus) return;
        const x = placedRef.current.find(p => p.h.id === focus.hid);
        if (!x?.at) return;
        const at: [number, number] = [x.at.lng, x.at.lat];
        m.easeTo({ center: at, zoom: Math.max(m.getZoom(), 14), duration: 600 });
        if (ready.current) openPopup.current(x.h, at, x.at.approx);
    }, [focus]);

    if (!drawable) return <Empty>This browser can’t draw the map (it needs WebGL2, which may be turned off). Nearby families below still works.</Empty>;
    return <div ref={el} className="w-full rounded-lg overflow-hidden border border-surface-200 dark:border-surface-700 relative z-0 isolate h-[420px] sm:h-[560px]"
                role="region" aria-label="Map of parish households"/>;
}

/** The card shown when a home is tapped. */
function popup(h: Household, approx: boolean, showNearby: (hid: string) => void): HTMLElement {
    const box = document.createElement("div");
    box.className = "text-sm text-surface-900";
    const people = (h.people || []).filter(live).map(p => p.first).filter(Boolean).join(", ");
    box.innerHTML = "<div class=\"font-semibold text-base\">" + esc(famName(h)) + " family</div>"
        + "<div class=\"text-surface-600\">" + esc(mapAddress(h, "No street address")) + "</div>"
        + (approx ? "<div class=\"text-xs italic text-surface-500\">Placed by ZIP code only</div>" : "")
        + (people ? "<div class=\"mt-1\">" + esc(people) + "</div>" : "");
    const b = document.createElement("button");
    b.textContent = "Show nearby families";
    b.className = "mt-2 rounded-md bg-[#8a1c1c] px-3 py-1.5 text-xs font-medium text-white " + tap;
    b.onclick = () => { showNearby(h.id); document.getElementById("nearby")?.scrollIntoView({ behavior: "smooth" }); };
    box.appendChild(b);
    return box;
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
            <FamilyPicker families={families} value={center} onChange={setCenter}/>
            <div className="flex items-center gap-1 text-sm" role="group" aria-label="Distance">
                <span className="mr-1 text-surface-600">Within</span>
                {MILES.map(n => <button key={n} type="button" onClick={() => setWithin(String(n))} aria-pressed={mi === n}
                    className={"rounded-full border px-3 py-1 " + tap + (mi === n
                        ? " border-[#8a1c1c] bg-[#8a1c1c] text-white"
                        : " border-surface-300 dark:border-surface-700 hover:bg-surface-100 dark:hover:bg-surface-800")}>{n} mi</button>)}
            </div>
            {clergy && r && r.near.length > 0 && <Btn ghost onClick={saveAsSublist}>Save as a sublist</Btn>}
        </div>
        {c && r && <>
            {!placeOf(c) && <Note className="text-red-600">This family has no address or known ZIP code, so distances can’t be measured.</Note>}
            <b>{r.near.length} families within {mi} miles of the {famName(c)} family</b>
            {r.near.length ? <div className="overflow-x-auto"><table className={"w-full text-sm " + stackOnSmall}>
                <thead><tr className="text-left"><th className="p-1">Family</th><th className="p-1">Address</th><th className="p-1">Distance</th><th className="p-1">Members</th><th/></tr></thead>
                <tbody>{r.near.map(({ h, d }) => <tr key={h.id} className="border-t border-surface-200 dark:border-surface-700">
                    <td className="p-1">{famName(h)}, {headOf(h).first}</td>
                    <td className="p-1">{mapAddress(h)}{!h.unlisted && !hasLocation(h) ? " (ZIP only)" : ""}</td>
                    <td className="p-1"><StackLabel>Distance</StackLabel>{d.toFixed(1)} mi</td>
                    <td className="p-1"><StackLabel>Members</StackLabel>{(h.people || []).filter(live).length}</td>
                    <td className="p-1">{!c.unlisted && !h.unlisted && <a className={"text-primary underline pointer-coarse:inline-flex pointer-coarse:items-center " + tap} target="_blank" rel="noopener noreferrer"
                                           href={"https://www.google.com/maps/dir/?api=1&origin=" + encodeURIComponent(mapAddress(c)) + "&destination=" + encodeURIComponent(mapAddress(h))}>Directions</a>}</td>
                </tr>)}</tbody>
            </table></div> : <Note>No families in that range. Try a larger distance.</Note>}
            {r.missing > 0 && <Note>{r.missing} families have no address or known ZIP code and are not included.</Note>}
        </>}
    </Panel>;
}

/**
 * Type any address, city or ZIP code and see the parish families closest to it.
 * The place is found from the ZIP code table and the directory itself, in the
 * browser: nothing typed is sent anywhere.
 */
function ClosestToPlace({ families, shown, loading, place, setPlace, onFocus, clergy }: {
    families: Household[]; shown: Household[]; loading: boolean; place: PlaceHit | null;
    setPlace: (p: PlaceHit | null) => void; onFocus: (hid: string) => void; clergy: boolean;
}) {
    const run = useRun();
    const [text, setText] = useState("");
    const [searched, setSearched] = useState("");
    const [problem, setProblem] = useState("");
    const [count, setCount] = useState("10");
    const limit = Number(count) || 10;
    const r = useMemo(() => place ? closestTo(place, shown, limit) : null, [place, shown, limit]);

    const find = () => {
        const typed = text.trim();
        if (!typed) { setProblem("Type an address, a city or a ZIP code first."); return; }
        const hit = findPlace(typed, families);
        setSearched(typed);
        if (!hit) {
            setPlace(null);
            setProblem("Couldn’t find “" + typed + "”. Try adding the city or a 5-digit ZIP code.");
            return;
        }
        setProblem("");
        setPlace(hit);
    };
    const clear = () => { setText(""); setSearched(""); setProblem(""); setPlace(null); };

    const saveAsSublist = () => {
        if (!place || !r) return;
        const name = window.prompt("Name for this sublist:", "Closest to " + place.label);
        if (!name?.trim()) return;
        run(() => saveSublist({ name: name.trim(), type: "static", filter: {}, memberIds: livingIds(r.near.map(x => x.h)), archived: false, created: isoDay() }),
            "Sublist saved");
    };

    return <Panel title="Closest to an address or city">
        <Note>Type any street address, city or ZIP code to see the parish families closest to it. Press Find or Enter.
            A ZIP code is placed at its center, and a street address at the center of its city or town, so distances are approximate.
            Nothing you type leaves this page.</Note>
        <form className="flex flex-wrap gap-2 items-center" role="search" onSubmit={e => { e.preventDefault(); find(); }}>
            <input className={inputClass + " w-full sm:w-96"} value={text} onChange={e => setText(e.target.value)}
                   placeholder="e.g. 123 Main St, Palatine or 60067" aria-label="Address, city or ZIP code"
                   autoComplete="off" enterKeyHint="search"/>
            <Btn type="submit">Find closest families</Btn>
            {(place || problem || text) && <Btn ghost type="button" onClick={clear}>Clear</Btn>}
        </form>
        {problem && <Note className="text-red-600"><span role="alert">{problem}</span></Note>}
        {loading && searched && !problem && <Note>Loading the directory…</Note>}
        {place && r && <>
            <div className="flex flex-wrap gap-2 items-center">
                <b>Closest families to {place.label}</b>
                <div className="flex items-center gap-1 text-sm" role="group" aria-label="How many families">
                    <span className="mr-1 text-surface-600">Show</span>
                    {COUNTS.map(n => <button key={n} type="button" onClick={() => setCount(String(n))} aria-pressed={limit === n}
                        className={"rounded-full border px-3 py-1 " + tap + (limit === n
                            ? " border-[#8a1c1c] bg-[#8a1c1c] text-white"
                            : " border-surface-300 dark:border-surface-700 hover:bg-surface-100 dark:hover:bg-surface-800")}>{n}</button>)}
                </div>
                {clergy && r.near.length > 0 && <Btn ghost onClick={saveAsSublist}>Save as a sublist</Btn>}
            </div>
            {place.kind !== "zip" && <Note>{place.label} is placed at its center, so each distance is from the center of {place.label}.</Note>}
            {r.near.length ? <ol className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
                {r.near.map(({ h, d, approx }, i) => <li key={h.id}>
                    <button type="button" onClick={() => onFocus(h.id)}
                            className={"w-full text-left flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-2 py-2 rounded-md min-h-11 hover:bg-surface-100 dark:hover:bg-surface-700 " + tap}
                            aria-label={"Show the " + famName(h) + " family on the map"}>
                        <span className="w-6 text-sm text-surface-500">{i + 1}.</span>
                        <span className="font-medium text-primary underline">{famName(h)}, {headOf(h).first}</span>
                        <span className="text-sm text-surface-600 dark:text-surface-400">{mapAddress(h)}</span>
                        <span className="ml-auto text-sm whitespace-nowrap">about {d < 0.1 ? "0.1" : d.toFixed(1)} mi{approx ? " (ZIP only)" : ""}</span>
                    </button>
                </li>)}
            </ol> : <Note>No families on the map to compare with.</Note>}
            <Note>Straight-line distances. Tap a family to see it on the map.</Note>
            {r.missing > 0 && <Note>{r.missing} families have no address or known ZIP code and are not included.</Note>}
        </>}
    </Panel>;
}
