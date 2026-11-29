import { withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";

/*
 * Saved widgets (canvas EmbedSetup step 6 "Save widget", the Widgets tab's rows): save, change,
 * list newest first, delete; settings are checked field by field (unknown values fall back);
 * editors only; another academy sees and changes nothing; RLS is fail-closed.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const as = (a: AuthData) => ({ authData: a });

const settings = {
  look: "card" as const,
  mode: "inline" as const,
  theme: "auto" as const,
  lang: "ar" as const,
  keyId: null,
  branch: null,
};

let A: OpsWorld;
let B: OpsWorld;

beforeAll(async () => {
  A = await opsWorld("swga");
  B = await opsWorld("swgb");
});

describe("saved widgets", () => {
  it("save, change, list and delete; settings are checked field by field", async () => {
    const one = await marketing.createSavedWidget(
      { idempotencyKey: idem(), name: "  Trial booking  ", widget: "trial", settings },
      as(A.owner),
    );
    expect(one).toMatchObject({ name: "Trial booking", widget: "trial", settings });
    expect(one.id).toMatch(/^wdg_[A-Za-z0-9_-]{12}$/);
    const odd = await marketing.createSavedWidget(
      {
        idempotencyKey: idem(),
        name: "Timetable",
        widget: "timetable",
        settings: { ...settings, keyId: "nope", branch: "<b>" },
      },
      as(A.owner),
    );
    expect(odd.settings).toEqual({ ...settings, keyId: null, branch: null });
    // A look that isn't offered never gets past the request's own type.
    await expect(
      marketing.createSavedWidget(
        {
          idempotencyKey: idem(),
          name: "Neon",
          widget: "timetable",
          settings: { ...settings, look: "neon" } as never,
        },
        as(A.owner),
      ),
    ).rejects.toThrow(/look/);
    const changed = await marketing.saveSavedWidget(
      {
        idempotencyKey: idem(),
        id: one.id,
        name: "Trial booking, blog",
        widget: "trial",
        settings: { ...settings, theme: "dark" },
      },
      as(A.owner),
    );
    expect(changed.settings.theme).toBe("dark");
    const list = await marketing.listSavedWidgets(as(A.owner));
    expect(list.widgets.map((w) => w.id)).toEqual([one.id, odd.id]);
    expect(list).toMatchObject({ limit: 50, canManage: true });
    expect(JSON.stringify(list)).not.toMatch(/usr_|@/);

    expect(
      await code(
        marketing.createSavedWidget(
          { idempotencyKey: idem(), name: "", widget: "trial", settings },
          as(A.owner),
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        marketing.createSavedWidget(
          { idempotencyKey: idem(), name: "X", widget: "chat", settings },
          as(A.owner),
        ),
      ),
    ).toBe("invalid_argument");

    expect(
      await marketing.deleteSavedWidget({ idempotencyKey: idem(), id: odd.id }, as(A.owner)),
    ).toEqual({ deleted: true });
    expect((await marketing.listSavedWidgets(as(A.owner))).widgets.map((w) => w.id)).toEqual([
      one.id,
    ]);
  });

  it("editors only; another academy sees and changes nothing", async () => {
    const mine = await marketing.createSavedWidget(
      { idempotencyKey: idem(), name: "Branches", widget: "branches", settings },
      as(A.owner),
    );
    expect(await code(marketing.listSavedWidgets(as(A.coach)))).toBe("permission_denied");
    expect((await marketing.listSavedWidgets(as(B.owner))).widgets).toEqual([]);
    expect(
      await code(
        marketing.saveSavedWidget(
          { idempotencyKey: idem(), id: mine.id, name: "Mine now", widget: "branches", settings },
          as(B.owner),
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(marketing.deleteSavedWidget({ idempotencyKey: idem(), id: mine.id }, as(B.owner))),
    ).toBe("not_found");
  });

  it("RLS is fail-closed: a query outside withTenant sees no saved widgets", async () => {
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM site_widgets`),
    );
    expect(rows[0]!.n).toBe(0);
  });
});
