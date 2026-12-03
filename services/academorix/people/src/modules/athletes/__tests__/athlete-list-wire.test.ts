/**
 * @file athlete-list-wire.test.ts
 * @description A list row never carries a photo of the child (ACA-3346, CTO ruling: a list shows
 * the athlete's character, never a real photo; design-map rule 13) nor the medical notes (special
 * category). athleteListWire and the console's list row (adminRow) send photoUrl null for every
 * athlete, while the single-record wire still carries the photo the athlete has, so dropping the
 * null from the list wire fails here. Runtime: plain Vitest (no Encore, no database).
 */
import { describe, expect, it, vi } from "vitest";

import type { Athlete } from "../../../database/entities/entities";
import { adminRow, athleteListWire, athleteWire, type Bundle } from "../services/views.service";

// The wire mappers are pure; the authz helper (and the Encore runtime behind it) stays out of
// plain Vitest. No mapper under test asks it anything.
vi.mock("#lib/authz", () => ({ can: () => false }));

const PHOTO = "https://files.example.com/athletes/zayd.jpg";

const athlete = (id: string, over: Partial<Record<string, unknown>> = {}): Athlete =>
  ({
    id,
    firstName: "Zayd",
    lastName: "Haddad",
    dateOfBirth: "2015-04-02",
    gender: "male",
    photoUrl: PHOTO,
    avatar: { character: "omar" },
    createdAt: new Date("2026-09-01T08:00:00.000Z"),
    status: "active",
    personId: null,
    medicalNotes: "Asthma: inhaler in the bag",
    version: 3,
    scopePath: "root",
    ...over,
  }) as unknown as Athlete;

const ROWS = [
  athlete("ath_photo"),
  athlete("ath_second", { firstName: "Salma", photoUrl: "https://files.example.com/s.png" }),
  athlete("ath_none", { firstName: "Omar", photoUrl: null, medicalNotes: null }),
];

const bundle = (rows: Athlete[]): Bundle => ({
  athletes: new Map(rows.map((a) => [a.id as string, a])),
  links: [],
  guardians: new Map(),
  docs: [],
  enrollments: [],
  transfers: [],
  teams: new Map(),
  statusChanges: [],
});

describe("athleteListWire", () => {
  it("the single-record wire still carries the photo (the fixture really has one)", () => {
    expect(athleteWire(ROWS[0]!).photoUrl).toBe(PHOTO);
  });

  it("sends photoUrl null for every list row, photo or not", () => {
    for (const a of ROWS) expect(athleteListWire(a).photoUrl, a.id as string).toBeNull();
  });

  it("never carries the medical notes", () => {
    for (const a of ROWS) expect(athleteListWire(a).medicalNotes, a.id as string).toBeNull();
  });

  it("keeps the character, so the list shows it instead", () => {
    expect(athleteListWire(ROWS[0]!).avatar).toEqual(athleteWire(ROWS[0]!).avatar);
    expect(athleteListWire(ROWS[0]!).avatar).toMatchObject({ character: "omar" });
  });

  it("the console list row (adminRow) sends no photo for any athlete", () => {
    const b = bundle(ROWS);
    const now = new Date("2026-12-03T10:00:00.000Z");
    for (const a of ROWS) {
      const row = adminRow(b, a.id as string, now);
      expect(row.athlete.photoUrl, a.id as string).toBeNull();
      expect(row.athlete.medicalNotes, a.id as string).toBeNull();
    }
  });
});
