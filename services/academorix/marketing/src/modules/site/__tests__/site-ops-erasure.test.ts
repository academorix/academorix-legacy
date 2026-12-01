import { newPublicId, withGlobal } from "@academorix/db";
import { afterAll, describe, expect, it } from "vitest";

import { getOrm } from "../../../database/orm";
import { ERASED_NAME, onAccountErasedSiteOps } from "../listeners/site-ops-erasure.listener";

/*
 * An erased account's name on the platform's global website content (a words change's author,
 * sender, decider and approver; the operator who recorded a native reader's read) is replaced; the
 * ids stay, other operators' names stay, and a redelivery changes nothing (audit 16 Nov).
 */

const erased = newPublicId("user");
const kept = newPublicId("user");
const LOCALE = "fil";

afterAll(async () => {
  await withGlobal(await getOrm(), async (em) => {
    await em.execute(`DELETE FROM site_word_versions WHERE author_name LIKE 'Erasure test %'`);
    await em.execute(`DELETE FROM site_language_reads WHERE reader_name = 'Erasure Test Reader'`);
  });
});

describe("account erasure and website content names", () => {
  it("replaces the erased operator's names and only theirs; the ids stay", async () => {
    const orm = await getOrm();
    await withGlobal(orm, async (em) => {
      await em.execute(
        `INSERT INTO site_word_versions (status, author_id, author_name, submitted_by, submitted_name,
           decided_by, decided_name, approver_id, approver_name, created_at, updated_at)
         VALUES ('rejected', ?, 'Erasure test author', ?, 'Erasure test sender', ?, 'Erasure test decider',
           ?, 'Erasure test approver', now(), now())`,
        [erased, kept, kept, erased],
      );
      await em.execute(`DELETE FROM site_language_reads WHERE locale = ?`, [LOCALE]);
      await em.execute(
        `INSERT INTO site_language_reads (locale, reader_name, read_on, recorded_by, recorded_name, recorded_at)
         VALUES (?, 'Erasure Test Reader', current_date, ?, 'Erasure test recorder', now())`,
        [LOCALE, erased],
      );
    });
    const first = await onAccountErasedSiteOps({ version: 1, userId: erased });
    expect(first).toEqual({ words: 1, reads: 1 });
    const [v] = await withGlobal(orm, (em) =>
      em.execute<Record<string, string>[]>(
        `SELECT author_id, author_name, submitted_name, decided_name, approver_id, approver_name
           FROM site_word_versions WHERE author_id = ?`,
        [erased],
      ),
    );
    expect(v).toMatchObject({
      author_id: erased,
      author_name: ERASED_NAME,
      approver_id: erased,
      approver_name: ERASED_NAME,
      // The other operator's roles on the same change keep their names.
      submitted_name: "Erasure test sender",
      decided_name: "Erasure test decider",
    });
    const [r] = await withGlobal(orm, (em) =>
      em.execute<Record<string, string>[]>(
        `SELECT recorded_by, recorded_name, reader_name FROM site_language_reads WHERE locale = ?`,
        [LOCALE],
      ),
    );
    expect(r).toMatchObject({ recorded_by: erased, recorded_name: ERASED_NAME });
    // The native reader is not an account: their name is not this handler's to touch.
    expect(r!.reader_name).toBe("Erasure Test Reader");
    // Another account's erasure leaves the language record (recorded by the erased one) alone.
    expect(await onAccountErasedSiteOps({ version: 1, userId: kept })).toMatchObject({ reads: 0 });
  });
});
