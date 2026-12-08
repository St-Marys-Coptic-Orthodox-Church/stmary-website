import { describe, expect, it } from "vitest";
import {
    contentDocToSearchItem,
    filterSearchItems,
    householdToSearchItem,
    type SearchItem,
} from "./globalSearch";
import type { Household } from "../directory/types";

const sampleFamily: Household = {
    id: "h1",
    street: "412 N Plum Grove Rd",
    city: "Palatine",
    state: "IL",
    zip: "60067",
    people: [
        { id: "p1", first: "Mina", last: "Girgis", relation: "head", status: "active", phone: "(847) 555-0142" },
        { id: "p2", first: "Sarah", last: "Girgis", nickname: "Mimi", relation: "spouse", status: "active", occupation: "Pharmacist" },
    ],
};

const sampleAnnouncement = contentDocToSearchItem(
    "announcements",
    "Announcement",
    "a1",
    { title: "Nativity Fast Liturgy Schedule", body: "Wednesday and Friday at 6:30 AM in the main sanctuary." },
    ["title", "body"]
);

const items: SearchItem[] = [
    householdToSearchItem(sampleFamily),
    sampleAnnouncement,
];

describe("globalSearch", () => {
    it("matches family members by nickname and highlights the matched member", () => {
        const res = filterSearchItems(items, "mimi");
        expect(res).toHaveLength(1);
        expect(res[0].title).toBe("Girgis family");
        expect(res[0].subtitle).toContain("Sarah Girgis (Mimi)");
    });

    it("supports multi-token broad queries across member and town", () => {
        const res = filterSearchItems(items, "pharmacist palatine");
        expect(res).toHaveLength(1);
        expect(res[0].entityId).toBe("h1");
    });

    it("matches website content by body keywords and respects kind filter", () => {
        const res = filterSearchItems(items, "sanctuary", "content");
        expect(res).toHaveLength(1);
        expect(res[0].title).toBe("Nativity Fast Liturgy Schedule");
        expect(filterSearchItems(items, "sanctuary", "family")).toHaveLength(0);
    });
});
