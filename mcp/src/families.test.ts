import { expect, test, vi } from "vitest";

const docs: Record<string, object> = {
    unlisted: { familyName: "Hidden", street: "1 Secret St", city: "Chicago", state: "IL", zip: "60601", unlisted: true, people: [] },
    listed: { familyName: "Open", street: "2 Main St", city: "Chicago", state: "IL", zip: "60601", people: [] }
};

vi.mock("firebase-admin/firestore", () => ({
    getFirestore: () => ({
        collection: () => ({
            doc: (id: string) => ({ get: async () => ({ exists: id in docs, data: () => docs[id] }) })
        })
    })
}));

const { familyDetail } = await import("./families.js");

test("an unlisted family's street address is withheld", async () => {
    const f = await familyDetail("unlisted");
    expect(JSON.stringify(f)).not.toContain("Secret");
    expect(f?.address).toEqual({ withheld: expect.any(String), city: "Chicago", state: "IL" });
});

test("a listed family's address is shared", async () => {
    expect((await familyDetail("listed"))?.address).toMatchObject({ street: "2 Main St", zip: "60601" });
});
