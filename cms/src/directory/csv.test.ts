import { describe, expect, test } from "vitest";
import type { Household } from "./types";
import {
    DIRECTORY_HEAD, dirRows, importHousehold, importIntake, importParse, normDate, normMD, normParish, normRank, normRel,
    normStatus, parseCSV, TEMPLATE_HEAD, templateCSV, toCSV
} from "./csv";

// Made-up families only.
const NOW = new Date(2026, 11, 6, 12);

describe("CSV text", () => {
    test("quotes cells with commas, quotes and line breaks", () => {
        expect(toCSV([["a", "b,c", "say \"hi\"", "two\nlines", null, 3]])).toBe("a,\"b,c\",\"say \"\"hi\"\"\",\"two\nlines\",,3");
    });

    test("keeps formula-looking values as text, and reads them back unchanged", () => {
        const row = ["=HYPERLINK(\"http://bad.example\",\"x\")", "+1 224-210-5859", "-1", "@me", "plain", "it's fine"];
        const text = toCSV([row]);
        expect(text.startsWith("\"'=HYPERLINK(")).toBe(true);
        expect(text).toContain(",'+1 224-210-5859,'-1,'@me,plain,it's fine");
        expect(parseCSV(text)).toEqual([row]);
    });

    test("parses what it writes, with CRLF and a byte-order mark", () => {
        const rows = [["x", "y, z"], ["\"q\"", "line\r\nbreak"]];
        expect(parseCSV("﻿" + toCSV(rows))).toEqual(rows);
        expect(parseCSV("a,b\r\nc,d\r\n")).toEqual([["a", "b"], ["c", "d"]]);
        expect(parseCSV("a,b\nc,")).toEqual([["a", "b"], ["c", ""]]);
    });
});

describe("directory export", () => {
    const hs: Household[] = [
        { id: "z", street: "5 Hidden Ln", city: "Sampletown", state: "IL", zip: "60108", unlisted: true, people: [
            { id: "z1", first: "Una", last: "Zed", relation: "head", phone: "6305550130", status: "active",
                ...({ tier: "Drifting", visits: [{ notes: "private" }] } as object) }] },
        { id: "a", street: "6 Open Rd", city: "Sampletown", state: "IL", zip: "60137", people: [
            { id: "a1", first: "Abe", last: "Alpha", relation: "head", dob: "1970-01-02", parish: "both" },
            { id: "a2", first: "Old", last: "Alpha", relation: "father", status: "reposed" },
            { id: "a3", first: "Gone", last: "Alpha", relation: "son", status: "moved" }] },
        { id: "x", archived: true, people: [{ id: "x1", first: "Arch", last: "Ived" }] }
    ];

    test("one row per living member, sorted by family, unlisted addresses left out", () => {
        const rows = dirRows(hs, NOW);
        expect(rows[0]).toEqual(DIRECTORY_HEAD);
        expect(rows.slice(1).map(r => r[5])).toEqual(["Abe", "Una"]);
        expect(rows[1].slice(0, 5)).toEqual(["Alpha", "6 Open Rd", "Sampletown", "IL", "60137"]);
        expect(rows[2].slice(0, 5)).toEqual(["Zed", "", "", "", ""]);
        expect(rows[1][19]).toBe("SMC and AMC");
    });

    test("never includes tiers or visits", () => {
        const text = toCSV(dirRows(hs, NOW));
        expect(text).not.toMatch(/tier|Drifting|private|visit/i);
        expect(DIRECTORY_HEAD.join()).not.toMatch(/tier|visit/i);
    });
});

describe("import", () => {
    test("the template has no tier column and parses back to one family", () => {
        expect(TEMPLATE_HEAD).not.toContain("tier");
        const fams = importParse(templateCSV(), NOW);
        expect(fams).toHaveLength(1);
        expect(fams[0].people.map(p => p.relation)).toEqual(["head", "spouse"]);
    });

    test("groups rows into families and tidies values", () => {
        const csv = [
            "First,Last,Street,Zip,DOB,Birthday,Sex,Relation,Status,Sunday Church,Rank,Age Group,Unlisted,By Marriage",
            "Ida,Import,7 New St,60139,3/4/85,,female,Wife,2nd church,St Mary,deacon,,yes,",
            "Jon,Import,7 New St,60139,,Mar 9,m,Head of household,,AMC,,,,",
            ",,,,,,,,,,,,,",
            "Kim,Other,,,1999-02-30,13/40,,grandson,visitor,,,25,,y"
        ].join("\n");
        const fams = importParse(csv, NOW);
        expect(fams.map(f => f.rows)).toEqual([2, 1]);
        const [ida, jon] = fams[0].people;
        expect(fams[0]).toMatchObject({ street: "7 New St", zip: "60139", state: "IL", lat: 41.92, lng: -88.079, geoPrecision: "zip", unlisted: true, archived: false });
        expect(ida).toMatchObject({ dob: "1985-03-04", sex: "F", relation: "spouse", status: "second", parish: "SMC", rank: "Deacon" });
        expect(ida.statusHistory).toEqual([{ status: "second", date: "2026-12-06" }]);
        expect(jon).toMatchObject({ bmonth: 2, bday: 9, sex: "M", relation: "head", status: "active", parish: "AMC" });
        expect(jon).not.toHaveProperty("dob");
        const kim = fams[1].people[0];
        expect(kim).toMatchObject({ relation: "grandson", status: "visitor", ageGroup: "18 to 29", byMarriage: true });
        expect(kim).not.toHaveProperty("dob");
        expect(kim).not.toHaveProperty("bmonth");
        expect(fams[1]).toMatchObject({ lat: null, lng: null });
        expect(JSON.stringify(fams)).not.toMatch(/tier/);
    });

    test("needs first and last columns, and data rows", () => {
        expect(() => importParse("first,last", NOW)).toThrow(/no data rows/);
        expect(() => importParse("name\nBob", NOW)).toThrow(/first and last/);
    });

    test("what gets saved: no row count on households, an intake entry for the queue", () => {
        const [f] = importParse(templateCSV(), NOW);
        const h = importHousehold(f);
        expect(h).not.toHaveProperty("rows");
        expect(h).not.toHaveProperty("id");
        const i = importIntake(f, "2026-12-06T12:00:00.000Z");
        expect(i).toMatchObject({ status: "pending", source: "CSV import", receivedAt: "2026-12-06T12:00:00.000Z" });
        expect(i.household).toMatchObject({ street: "100 Example Ln", zip: "60108", unlisted: false });
        expect(i.people).toHaveLength(2);
        expect(JSON.stringify(i)).not.toMatch(/undefined|"rows"/);
    });
});

describe("value cleanup", () => {
    test("dates", () => {
        expect(normDate("2010-3-4")).toBe("2010-03-04");
        expect(normDate("3/4/10")).toBe("2010-03-04");
        expect(normDate("3/4/45")).toBe("1945-03-04");
        expect(normDate("13/45/2010")).toBe("");
        expect(normDate("2023-02-29")).toBe("");
        expect(normDate("soon")).toBe("");
        expect(normMD("12/25")).toEqual({ m: 11, d: 25 });
        expect(normMD("Sept 5")).toEqual({ m: 8, d: 5 });
        expect(normMD("x")).toEqual({ m: "", d: "" });
    });

    test("relations, statuses and Sunday church", () => {
        expect(normRel("Husband")).toBe("spouse");
        expect(normRel("cousin")).toBe("other");
        expect(normRank("Subdeacon")).toBe("Subdeacon (Epideacon)");
        expect(normRank("reader")).toBe("Reader (Anagnostis)");
        expect(normRank("bishop")).toBe("");
        expect(normStatus("Reposed")).toBe("reposed");
        expect(normStatus("")).toBe("active");
        expect(normParish("Archangel Michael")).toBe("AMC");
        expect(normParish("SMC and AMC")).toBe("both");
        expect(normParish("elsewhere")).toBe("");
    });
});
