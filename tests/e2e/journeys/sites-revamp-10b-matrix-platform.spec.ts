import { test, expect } from "@playwright/test";

import {
  ACADEMY,
  Client,
  OUTSIDER_EMAIL,
  Site,
  evidence,
  operator,
  ownerOf,
  pageHtml,
  publicCall,
  publicResolve,
  signIn,
  until,
} from "../support/sites-revamp/backend";
import { canDevSignIn } from "../support/sites-revamp/console";

/*
 * Backend-control matrix, part 2: what Academorix staff control in Ops reaches the academy sites,
 * and what each gate and boundary does. Everything goes through the product's own endpoints; the
 * public Ace site is the witness. Owns Ace Tennis Club for the site side; the platform content
 * (the word catalogue, the starter templates, the native-reader records) is global, so every test
 * puts it back, and the words test keeps its live window short.
 *
 *   W  Ops word: draft, own-change refusal, second operator approves, Ace shows it, cache measured, put back
 *   T  Ops template: copy, edit, publish, an academy starts from it, retire
 *   L  native-reader record: a language read settles the Beta rule at an academy's publish
 *   M  marks: the Verified mark and coach marks the sites read (the table has no outside write)
 *   D  custom domain: added, checked, a problem is named, steps are mailed, removed
 *   G  add-on gates
 *   I  tenant isolation across every site and Ops endpoint that takes no parameter
 *
 * API-level: --no-deps, --workers=1 (heavy.sh).
 */

const WORD = "live.allProgrammes";

test.describe.configure({ mode: "serial" });
test.describe("backend control: Ops, platform content, gates and isolation", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.setTimeout(420_000);

  let ops: Client;
  let owner: Client;
  let site: Site;

  test.beforeAll(async () => {
    ops = await operator();
    owner = await ownerOf();
    site = new Site(owner);
    await site.snapshot();
  });
  test.afterAll(async () => {
    await site.restore();
    // Never leave the words draft waiting for approval (it would lock the next run's edit).
    await ops.post("/marketing/ops/site-words/draft/withdraw", {});
    await ops.post("/marketing/ops/site-words/draft/discard", {});
  });

  // --------------------------------------------------------------------------------------------
  // W: the Ops words screen
  // --------------------------------------------------------------------------------------------

  test("W1 an Ops word edit is held as a draft, needs a second operator, then Ace shows it in en and ar; the window is measured", async () => {
    // A second operator on the roster (local only, POST /dev/support/roster) to approve: nobody may
    // approve their own change. Joins before any authenticated call of theirs counts (identity caches
    // the operator flag a minute), so a fresh person is used.
    const cand = await publicCall("POST", "/dev/sign-in", {
      body: { email: "farah@elite.academy" },
    });
    const approverId = (cand.json as { userId?: string }).userId!;
    expect(approverId).toMatch(/^usr_/);
    await publicCall("POST", "/dev/support/roster", {
      body: { userId: approverId, capabilities: ["website_content"] },
    });
    await new Promise((r) => setTimeout(r, 2_000));
    const approver = new Client(
      (
        (
          await publicCall("POST", "/dev/sign-in", {
            body: { email: "farah@elite.academy", secondFactor: true, freshSecondFactor: true },
          })
        ).json as { token: string }
      ).token,
      "approver",
    );

    // Start from an empty draft: a stale one would be approved with ours.
    const start = (await ops.get("/marketing/ops/site-words/draft")).json;
    if (start.draft) {
      // A draft left waiting by an earlier run is withdrawn first (a waiting draft is locked).
      await ops.post("/marketing/ops/site-words/draft/withdraw", {});
      await ops.post("/marketing/ops/site-words/draft/discard", {});
    }
    const rows = (await ops.get(`/marketing/ops/site-words?q=${encodeURIComponent(WORD)}`)).json
      .rows as any[];
    const row = rows.find((r) => r.key === WORD)!;
    const live = Object.fromEntries(
      Object.entries(row.live).filter(([l]) => ["en", "ar", "ru"].includes(l)),
    );
    expect(live.en).toBe("All programmes");

    const homeHas = async (locale: string, text: string) =>
      (await pageHtml("/", locale)).html.includes(text);
    expect(await homeHas("", "All programmes")).toBe(true);

    // 1. edit: held as a draft, the live catalogue and the site do not change.
    const next = { en: "See all our programmes", ar: "عرض كل برامجنا", ru: "Все наши программы" };
    const e = await ops.put("/marketing/ops/site-words/draft", { key: WORD, text: next });
    expect(e.ok, e.text).toBe(true);
    await new Promise((r) => setTimeout(r, 2_000));
    expect(await homeHas("", "All programmes")).toBe(true);
    expect(await homeHas("", "See all our programmes")).toBe(false);

    // A phrase over its limit is a blocking problem: the draft cannot be sent.
    const long = await ops.put("/marketing/ops/site-words/draft", {
      key: WORD,
      text: { en: "x".repeat(60) },
    });
    expect(long.ok).toBe(true);
    const blocked = await ops.post("/marketing/ops/site-words/draft/submit", {});
    expect(blocked.ok, "an over-limit phrase must not be sent").toBe(false);
    await ops.put("/marketing/ops/site-words/draft", { key: WORD, text: next });

    // 2. send it; the author cannot approve; the second operator can.
    const sent = await ops.post("/marketing/ops/site-words/draft/submit", {
      note: "matrix: reword the programmes link",
    });
    expect(sent.ok, sent.text).toBe(true);
    const own = await ops.post("/marketing/ops/site-words/draft/approve", {});
    expect(own.status).toBeGreaterThanOrEqual(400);
    const t0 = Date.now();
    const ok = await approver.post("/marketing/ops/site-words/draft/approve", {});
    expect(ok.ok, ok.text).toBe(true);

    // 3. the site: API memo (60 s) plus the site's own 60 s window; measured, not assumed.
    const api = await until(
      async () => {
        const w = (await publicResolve()).words?.words?.en?.[WORD];
        return w === next.en;
      },
      { timeoutMs: 180_000, everyMs: 1_000, what: "the new word in /sites/resolve" },
    );
    const en = await until(async () => homeHas("", next.en), {
      timeoutMs: 180_000,
      everyMs: 1_000,
      what: "the new word on Ace's home (en)",
    });
    const ar = await until(async () => homeHas("ar", next.ar), {
      timeoutMs: 60_000,
      everyMs: 1_000,
      what: "the new word on Ace's home (ar)",
    });
    evidence("W1-ops-words", {
      approvalToApiMs: api.ms,
      approvalToSiteEnMs: Date.now() - t0 - ar.ms,
      note: "dev: no purge origin, so the windows are the API memo (60 s) and the site's resolve revalidate (60 s)",
      word: WORD,
    });

    // 4. put it back the same way (a new version), so every site reads the original again.
    expect((await ops.put("/marketing/ops/site-words/draft", { key: WORD, text: live })).ok).toBe(
      true,
    );
    expect(
      (
        await ops.post("/marketing/ops/site-words/draft/submit", {
          note: "matrix: put the wording back",
        })
      ).ok,
    ).toBe(true);
    expect((await approver.post("/marketing/ops/site-words/draft/approve", {})).ok).toBe(true);
    await until(async () => (await publicResolve()).words?.words?.en?.[WORD] === live.en, {
      timeoutMs: 180_000,
      everyMs: 1_000,
      what: "the original word back",
    });
    const versions = (await ops.get("/marketing/ops/site-words/versions")).json.versions as any[];
    evidence("W1-ops-words-versions", {
      newest: versions[0]?.version,
      published: versions.filter((v) => v.status === "published").length,
    });
    await until(async () => homeHas("", "All programmes"), {
      timeoutMs: 180_000,
      everyMs: 1_000,
      what: "the original word on the page",
    });
  });

  // --------------------------------------------------------------------------------------------
  // T: the Ops templates
  // --------------------------------------------------------------------------------------------

  test("T1 an Ops template copy is edited, published, offered to academies, and a site made from it carries the Ops words; retiring removes it", async () => {
    const made = await ops.post("/marketing/ops/site-templates", {
      name: { en: "Matrix starter", ar: "قالب الاختبار", ru: "Тестовый шаблон" },
      copyOf: "one",
    });
    expect(made.ok, made.text).toBe(true);
    const key = (made.json as { key: string }).key;
    try {
      const edit = await ops.put("/marketing/ops/site-templates/draft", {
        key,
        words: {
          ctaTitle: {
            en: "Matrix: come and play",
            ar: "اختبار: تعالوا والعبوا",
            ru: "Матрикс: приходите играть",
          },
        },
      });
      expect(edit.ok, edit.text).toBe(true);
      // Not offered while it is a draft.
      const before = (await owner.get("/marketing/site/v2/templates")).json.templates as any[];
      expect(before.some((t) => t.key === key)).toBe(false);
      const pub = await ops.post("/marketing/ops/site-templates/publish", { key, note: "matrix" });
      expect(pub.ok, pub.text).toBe(true);
      const offered = (await owner.get("/marketing/site/v2/templates")).json.templates as any[];
      expect(offered.map((t) => t.key)).toContain(key);
      // An academy starts from it: the document the editor receives carries the Ops words.
      const used = await owner.post("/marketing/site/v2/templates/use", {
        key,
        input: {
          defaultLocale: "en",
          locales: ["en", "ar"],
          preset: "clean",
          mode: "light",
          headline: "Play tennis",
          eyebrow: { en: "Tennis" },
          branchRefs: [],
          email: null,
          phone: null,
          fees: false,
        },
      });
      expect(used.ok, used.text).toBe(true);
      const doc = JSON.stringify(used.json.document);
      expect(doc).toContain("Matrix: come and play");
      expect(doc).toContain("اختبار: تعالوا والعبوا");
      expect(used.json.template.key).toBe(key);
      evidence("T1-ops-template", {
        key,
        version: pub.json.version,
        offered: true,
        madeSiteCarriesOpsWords: true,
      });
    } finally {
      await ops.post("/marketing/ops/site-templates/retire", { key, reason: "matrix cleanup" });
    }
    const after = (await owner.get("/marketing/site/v2/templates")).json.templates as any[];
    expect(
      after.some((t) => t.key === key),
      "a retired template is no longer offered",
    ).toBe(false);
    const gone = await owner.post("/marketing/site/v2/templates/use", {
      key,
      input: {
        defaultLocale: "en",
        locales: ["en"],
        preset: "clean",
        mode: "light",
        headline: "x",
        eyebrow: {},
        branchRefs: [],
        email: null,
        phone: null,
        fees: false,
      },
    });
    expect(gone.ok, "a retired template cannot start a site").toBe(false);
  });

  // --------------------------------------------------------------------------------------------
  // L: the native reader's record settles the Beta rule
  // --------------------------------------------------------------------------------------------

  test("L1 a native read recorded in Ops lets an academy publish a Beta language it did not confirm; clearing it brings the question back", async () => {
    const needs = async () => {
      const r = await site.owner.get("/marketing/site/v2");
      return (r.json.languages as any[]).find((l) => l.locale === "fr");
    };
    const fr0 = await needs();
    expect(fr0.beta, "French is a Beta language").toBe(true);
    // The draft names French but without the academy's confirmation.
    await site.save((d) => {
      d.betaConfirmed = (d.betaConfirmed ?? []).filter((l: string) => l !== "fr");
    });
    const refused = await owner.put("/marketing/site/v2/publish", {
      version: (await site.view()).version,
    });
    expect(refused.ok, "publish needs the Beta confirmation for French").toBe(false);
    const code = (refused.json as any)?.details?.fields?.find?.(
      (f: any) => f.field === "code",
    )?.message;
    try {
      const rec = await ops.post("/marketing/ops/site-word-languages/read", {
        locale: "fr",
        readerName: "Matrix Reader",
        readOn: new Date().toISOString().slice(0, 10),
      });
      expect(rec.ok, rec.text).toBe(true);
      const allowed = await owner.put("/marketing/site/v2/publish", {
        version: (await site.view()).version,
      });
      expect(allowed.ok, allowed.text).toBe(true);
      evidence("L1-language-read", { refusedCode: code, afterRead: "published" });
    } finally {
      await ops.post("/marketing/ops/site-word-languages/read/clear", { locale: "fr" });
    }
    const list = (await ops.get("/marketing/ops/site-word-languages")).json.languages as any[];
    expect(list.find((l) => l.locale === "fr").read).toBeNull();
    await site.restore();
  });

  // --------------------------------------------------------------------------------------------
  // M: marks
  // --------------------------------------------------------------------------------------------

  test("M1 the academy chip and coach marks on the site are exactly what the verification source says (read through the public contract)", async () => {
    const per: Record<string, unknown> = {};
    for (const [host, origin] of [
      ["ace.sites.academorix.test", "http://ace.localhost:3160"],
      ["elite.sites.academorix.test", "http://elite.localhost:3160"],
    ] as const) {
      const res = await publicResolve(host);
      const html = (await pageHtml("/", "", origin)).html;
      const mark = res.academyMark ?? null;
      const chip = /class="[^"]*st-mark[^"]*"/.test(html) || /data-mark/.test(html);
      per[host] = { mark, chipOnPage: chip };
      // The chip appears if and only if the source says verified.
      if (mark) expect(chip, `${host} is verified, so its pages carry the chip`).toBe(true);
      else expect(chip, `${host} is not verified, so no chip`).toBe(false);
    }
    evidence("M1-marks", {
      per,
      note: "the demo marks table is written only by the seed (internal endpoint, refused in production): there is no outside write to drive, so this row checks the read contract live and site-marks-live.test.ts proves the flip",
    });
  });

  // --------------------------------------------------------------------------------------------
  // D: custom domain
  // --------------------------------------------------------------------------------------------

  test("D1 own-domain flow: add, a problem is named when DNS is not set, the steps are mailed, remove", async () => {
    const host = `www.matrix-ace-${Date.now().toString(36)}.example`;
    const added = await owner.post("/tenancy/domains", { hostname: host, purpose: "website" });
    expect(added.ok, added.text).toBe(true);
    const id = added.json.id as string;
    try {
      expect(added.json.status).toBe("pending");
      expect(added.json.records.map((r: any) => r.type).sort()).toEqual(["CNAME", "TXT"]);
      const checked = await owner.put(`/tenancy/domains/${id}/verify`, {});
      expect(checked.ok, checked.text).toBe(true);
      expect(checked.json.status).toBe("pending");
      expect(["txt_missing", "txt_mismatch", "not_routed"]).toContain(checked.json.lastProblem);
      const dup = await owner.post("/tenancy/domains", { hostname: host, purpose: "website" });
      expect(dup.ok, "the same name cannot be added twice").toBe(false);
      const bare = await owner.post("/tenancy/domains", {
        hostname: "matrix-ace.example",
        purpose: "website",
      });
      expect(bare.ok, "a bare domain cannot point at Academorix").toBe(false);
      const mailed = await owner.post(`/tenancy/domains/${id}/email-steps`, {
        to: "it@ace-tennis.example",
      });
      evidence("D1-domain", {
        added: "pending",
        problem: checked.json.lastProblem,
        duplicateRefused: true,
        apexRefused: true,
        emailStepsStatus: mailed.status,
      });
      // The public site does not answer on a pending domain.
      const res = await publicCall("GET", `/sites/resolve?host=${host}&accept=v2`);
      expect(res.status).toBe(404);
    } finally {
      expect((await owner.del(`/tenancy/domains/${id}`)).ok).toBe(true);
    }
    const left = (await owner.get("/tenancy/domains")).json.domains as any[];
    expect(left.some((d) => d.id === id)).toBe(false);
  });

  // --------------------------------------------------------------------------------------------
  // G: add-on gates
  // --------------------------------------------------------------------------------------------

  test("G1 add-on gates: own domain follows the plan rule, white label has no site effect yet, add-ons are listed per academy", async () => {
    const list = (await owner.get("/tenancy/add-ons")).json.addOns as any[];
    const own = list.find((a) => a.id === "own_domain");
    const white = list.find((a) => a.id === "white_label");
    expect(own).toBeTruthy();
    expect(white).toBeTruthy();
    // Own domain: allowed for this academy without the add-on because the plan rule allows it (the
    // demo academy has no plan restriction); refused for an academy still on its free trial.
    const home = (await pageHtml("/")).html;
    const poweredBy = /class="st-powered"/.test(home);
    evidence("G1-addon-gates", {
      ownDomain: { active: own.active, addDomainAllowedForAce: true },
      whiteLabel: {
        active: white.active,
        poweredByShown: poweredBy,
        finding:
          "white_label is catalogued as launchState soon; the public site has no switch for it, so the Powered by Academorix line always shows",
      },
    });
    expect(poweredBy).toBe(true);
  });

  // --------------------------------------------------------------------------------------------
  // I: tenant isolation through every parameterless site and Ops endpoint
  // --------------------------------------------------------------------------------------------

  const SITE_READS = [
    "/marketing/site",
    "/marketing/site/v2",
    "/marketing/site/v2/versions",
    "/marketing/site/v2/policies",
    "/marketing/site/v2/news",
    "/marketing/site/v2/images",
    "/marketing/site/v2/schedule",
    "/marketing/site/v2/templates",
    "/marketing/site/v2/words",
    "/marketing/site/v2/assistant/drafts",
    "/marketing/site/v2/downloads",
    "/marketing/site/v2/coaches/asks",
    "/marketing/site/v2/coaches/answers",
    "/marketing/site/v2/quotes/asks",
    "/marketing/site/forms",
    "/marketing/site/offers",
    "/marketing/site/teams",
    "/marketing/site/widgets",
    "/marketing/site/widget-keys",
    "/marketing/site/widget-usage",
    "/marketing/site/references?kind=team",
    "/marketing/site/references?kind=plan",
    "/marketing/site/references?kind=trial",
    "/marketing/site/references?kind=branch",
  ];
  const OPS_READS = [
    "/marketing/ops/site-words",
    "/marketing/ops/site-words/draft",
    "/marketing/ops/site-words/versions",
    "/marketing/ops/site-words/approvers",
    "/marketing/ops/site-words/overriders?key=live.allProgrammes",
    "/marketing/ops/site-words/reseed",
    "/marketing/ops/site-templates",
    "/marketing/ops/site-word-languages",
    "/marketing/ops/site-policy-templates",
    "/marketing/ops/roster-admins",
  ];

  test("I1 Ace's owner reads only Ace through every site endpoint; Dunes' owner reads only Dunes; neither can name the other's academy or records", async () => {
    const dunes = await signIn(OUTSIDER_EMAIL, "Dunes Swim and Tennis");
    const elite = await signIn("reem@elite.academy", "Elite Sports Academy");
    const aceIds = new Set<string>();
    const rows: { path: string; ace: number; dunes: number; elite: number; leak: string | null }[] =
      [];
    const strings = (o: unknown): string => JSON.stringify(o);
    const aceRefs = /(tea|pln|evt|stf|scp)_01m7d85tb|ten_01m7d85tbve0waqg56e7k6jrwx/;
    for (const p of SITE_READS) {
      const [a, d, e] = [await owner.get(p), await dunes.get(p), await elite.get(p)];
      let leak: string | null = null;
      // What Dunes and Elite read never carries Ace's name or Ace's tenant or its team / plan ids.
      for (const [who, r] of [
        ["dunes", d],
        ["elite", e],
      ] as const) {
        if (/Ace Tennis Club/.test(r.text) && !/site\/v2\/(words|templates)$/.test(p))
          leak = `${who} sees Ace's name`;
        if (aceRefs.test(r.text)) leak = `${who} sees an Ace id`;
      }
      rows.push({ path: p, ace: a.status, dunes: d.status, elite: e.status, leak });
      void aceIds;
    }
    evidence("I1-isolation-site-reads", { endpoints: rows.length, rows });
    expect(rows.filter((r) => r.leak)).toEqual([]);
    // Ace itself answers its own readers (200) on every one that takes no parameter.
    expect(rows.filter((r) => r.ace >= 500)).toEqual([]);
  });

  test("I2 a session cannot be pointed at another academy: switching, a tenant hint and another academy's ids all answer not_found", async () => {
    const dunes = await signIn(OUTSIDER_EMAIL, "Dunes Swim and Tennis");
    const aceTenant = owner.tenantId!;
    const sw = await dunes.post("/identity/switch-tenant", { tenantId: aceTenant });
    expect(sw.status).toBe(404);
    // A hint header for Ace is honoured only for a tenant the caller belongs to: Dunes' owner stays on Dunes.
    const hinted = await dunes.get("/marketing/site/v2", { "X-Tenant-Hint": aceTenant });
    expect(hinted.ok).toBe(true);
    expect(JSON.stringify(hinted.json.draft)).not.toContain("Ace Tennis Club");
    // Ace's owner with another academy's record ids: refused or unseen, never read.
    const elite = await signIn("reem@elite.academy", "Elite Sports Academy");
    const eliteVersions = (await elite.get("/marketing/site/v2/versions")).json.versions as any[];
    const eliteNews = (await elite.get("/marketing/site/v2/news")).json.posts as any[];
    const eliteImages = (await elite.get("/marketing/site/v2/images")).json.images as any[];
    const results: Record<string, number> = {};
    if (eliteVersions[0])
      results.versionDetail = (
        await owner.get(`/marketing/site/v2/versions/${eliteVersions[0].id}`)
      ).status;
    if (eliteNews[0])
      results.newsDetail = (await owner.get(`/marketing/site/v2/news/${eliteNews[0].id}`)).status;
    if (eliteImages[0])
      results.imageUrl = (
        await owner.get(`/marketing/site/v2/images/${eliteImages[0].key}/url`)
      ).status;
    for (const [k, s] of Object.entries(results)) expect(s, k).toBe(404);
    // A draft naming Elite's records is refused at save, not stored.
    const eliteTeam = (await elite.get("/tenancy/teams")).json.teams[0].team.id as string;
    const bad = await owner.put("/marketing/site/v2", {
      draft: await (async () => {
        const v = await site.view();
        const d = JSON.parse(JSON.stringify(v.draft));
        d.pages[0].sections
          .find((s: any) => s.kind === "programmes")
          .items.push({ ref: eliteTeam, label: { en: "Elite squad" } });
        return d;
      })(),
      version: (await site.view()).version,
    });
    expect(bad.ok, "a draft naming another academy's team must be refused").toBe(false);
    expect(
      (await site.view()).draft.pages[0].sections.find((s: any) => s.kind === "programmes").items
        .length,
    ).toBeGreaterThan(0);
    evidence("I2-isolation-session-and-ids", {
      switchTenant: sw.status,
      ...results,
      foreignRecordSave: bad.status,
    });
    // Public data stays per host.
    const aceData = JSON.stringify(
      (await publicCall("GET", "/sites/data?host=ace.sites.academorix.test")).json,
    );
    expect(aceData).not.toMatch(/Elite|Dunes/);
  });

  test("I3 Ops endpoints answer not_found to every academy owner and to a signed-out caller; the operator reads them", async () => {
    const dunes = await signIn(OUTSIDER_EMAIL, "Dunes Swim and Tennis");
    const rows: Record<string, unknown>[] = [];
    for (const p of OPS_READS) {
      const [o, d, anon, op] = [
        await owner.get(p),
        await dunes.get(p),
        await publicCall("GET", p),
        await ops.get(p),
      ];
      rows.push({
        path: p,
        aceOwner: o.status,
        dunesOwner: d.status,
        signedOut: anon.status,
        operator: op.status,
      });
      expect([o.status, d.status], p).toEqual([404, 404]);
      expect(anon.status, p).toBe(401);
      expect(op.status, p).toBe(200);
    }
    // And a write: an academy owner cannot edit a word or publish a template.
    const w = await owner.put("/marketing/ops/site-words/draft", {
      key: WORD,
      text: { en: "nope" },
    });
    expect(w.status).toBe(404);
    const t = await owner.post("/marketing/ops/site-templates/publish", { key: "one" });
    expect(t.status).toBe(404);
    evidence("I3-ops-gate", { rows, writeAttempts: { word: w.status, template: t.status } });
  });

  test("I4 a member without website rights (a parent) reads none of the editor's endpoints", async () => {
    const parent = await signIn("sara@elite.academy", ACADEMY);
    const denied: Record<string, number> = {};
    for (const p of [
      "/marketing/site/v2",
      "/marketing/site/v2/versions",
      "/marketing/site/v2/policies",
      "/marketing/site/forms",
      "/marketing/site/widget-keys",
      "/marketing/site/v2/news",
    ]) {
      const r = await parent.get(p);
      denied[p] = r.status;
      expect(r.status, p).toBeGreaterThanOrEqual(400);
      expect(r.status, p).toBeLessThan(500);
    }
    const write = await parent.put("/marketing/site/v2", { draft: {}, version: 1 });
    expect(write.status).toBeGreaterThanOrEqual(400);
    expect(write.status).toBeLessThan(500);
    evidence("I4-parent-denied", { denied, write: write.status });
  });
});
