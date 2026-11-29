import type { FamilyDocuments, QueueDocument } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { expiringDocuments } from "../document-expiry";

const doc = (id: string, daysToExpiry: number | null, archivedAt: string | null = null) =>
  ({ id, daysToExpiry, archivedAt }) as unknown as QueueDocument;

const family = (children: { name: string; documents: QueueDocument[] }[]) =>
  ({
    children: children.map((c, i) => ({ athleteId: `ath_${i}`, ...c })),
    signatures: [],
    actionCount: 0,
  }) as unknown as FamilyDocuments;

describe("expiringDocuments", () => {
  it("keeps documents within 30 days or expired, soonest first, across siblings", () => {
    const out = expiringDocuments(
      family([
        { name: "Sara", documents: [doc("a", 12), doc("b", 90), doc("c", null)] },
        { name: "Omar", documents: [doc("d", -3), doc("e", 30), doc("f", 31)] },
      ]),
    );
    expect(out.map((x) => [x.doc.id, x.childName])).toEqual([
      ["d", "Omar"],
      ["a", "Sara"],
      ["e", "Omar"],
    ]);
  });

  it("ignores archived records", () => {
    const out = expiringDocuments(
      family([{ name: "Sara", documents: [doc("a", 5, "2026-10-01T00:00:00Z")] }]),
    );
    expect(out).toEqual([]);
  });
});
