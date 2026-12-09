import { describe, expect, it } from "vitest";
import { localDate, normTime, parseTextCsv, smsHref, textKey, textState } from "./texts";

const now = new Date("2026-12-10T12:00:00");
const min = (n: number) => new Date(now.getTime() + n * 60_000);

describe("textState", () => {
    it("is upcoming before its time and due after", () => {
        expect(textState({ status: "scheduled", sendAt: min(5) }, now)).toBe("upcoming");
        expect(textState({ status: "scheduled", sendAt: min(-5) }, now)).toBe("due");
    });

    it("waits for approval past the late limit", () => {
        expect(textState({ status: "scheduled", sendAt: min(-4 * 60 - 1) }, now)).toBe("late");
        expect(textState({ status: "scheduled", sendAt: min(-4 * 60 - 1), lateOk: true }, now)).toBe("due");
    });

    it("turns a claim with no report into stuck, never back into due", () => {
        expect(textState({ status: "claimed", sendAt: min(-60), claimedAt: min(-10) }, now)).toBe("sending");
        expect(textState({ status: "claimed", sendAt: min(-60), claimedAt: min(-31) }, now)).toBe("stuck");
        expect(textState({ status: "claimed", sendAt: min(-60), claimedAt: null }, now)).toBe("stuck");
    });

    it("keeps finished states", () => {
        for (const s of ["sent", "failed", "cancelled"] as const)
            expect(textState({ status: s, sendAt: min(-1000) }, now)).toBe(s);
    });
});

describe("normTime", () => {
    it("reads 24-hour and am/pm times", () => {
        expect(normTime("8:30")).toBe("08:30");
        expect(normTime("8:30 PM")).toBe("20:30");
        expect(normTime("12:05 am")).toBe("00:05");
        expect(normTime("12:05pm")).toBe("12:05");
    });

    it("refuses what isn't a time", () => {
        for (const s of ["", "25:00", "13:00 pm", "8", "8:60", "noon"]) expect(normTime(s)).toBe("");
    });
});

describe("parseTextCsv", () => {
    const csv = [
        "Name,Phone,Date,Time,Message",
        "Test Person,(630) 555-0100,2026-12-25,,Merry Christmas",
        "\"Other, Person\",+1 630 555 0101,12/26/2026,6:15 PM,\"Hi, there\"",
        "Bad Phone,555-0100,2026-12-25,,x",
        "Bad Date,6305550102,Dec 25,,x",
        "No Message,6305550103,2026-12-25,,",
        "Test Person,(630) 555-0100,2026-12-25,8:00,Merry Christmas"
    ].join("\n");

    it("reads good rows, reports bad ones, and skips repeats", () => {
        const r = parseTextCsv(csv);
        expect(r.texts).toHaveLength(2);
        expect(r.texts[0]).toMatchObject({ toName: "Test Person", phone: "(630) 555-0100", body: "Merry Christmas" });
        expect(r.texts[0].sendAt).toEqual(localDate("2026-12-25", "08:00"));
        expect(r.texts[1]).toMatchObject({ toName: "Other, Person", body: "Hi, there" });
        expect(r.texts[1].sendAt).toEqual(localDate("2026-12-26", "18:15"));
        expect(r.errors).toHaveLength(3);
        expect(r.skipped).toBe(1);
    });

    it("skips texts already in the queue", () => {
        const existing = new Set([textKey({ phone: "6305550100", sendAt: localDate("2026-12-25", "08:00"), body: "Merry Christmas" })]);
        expect(parseTextCsv(csv, existing).texts).toHaveLength(1);
    });

    it("needs the Phone, Date and Message columns", () => {
        expect(parseTextCsv("Name,Phone\nA,6305550100").errors[0]).toMatch(/Phone, Date and Message/);
        expect(parseTextCsv("").errors).toEqual(["The file is empty."]);
    });

    it("normalizes formatted phones and rejects names over 200 characters", () => {
        const longName = "A".repeat(201);
        const r = parseTextCsv([
            "\uFEFFName,Phone,Date,Message",
            `Good,+1 630 555 0100 (mobile),2026-12-25,Hi`,
            `${longName},6305550101,2026-12-25,Hi`
        ].join("\r\n"));
        expect(r.texts).toHaveLength(1);
        expect(r.texts[0].phone).toBe("(630) 555-0100");
        expect(r.errors).toEqual(["Row 3: the name is over 200 characters."]);
    });
});

it("builds an sms: link with the body encoded", () => {
    expect(smsHref("(630) 555-0100", "Hi & bye")).toBe("sms:6305550100?&body=Hi%20%26%20bye");
});
