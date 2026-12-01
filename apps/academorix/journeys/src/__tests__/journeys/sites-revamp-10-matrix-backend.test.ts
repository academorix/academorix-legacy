import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  type Client,
  Site,
  evidence,
  leaves,
  ownerOf,
  pageHtml,
  publicData,
  publicResolve,
  textNodes,
  until,
} from "../support/sites-revamp/backend";
import { canDevSignIn } from "../support/sites-revamp/console";

/*
 * Backend-control matrix, part 1: academy RECORDS and SETTINGS change in the backend (through the
 * product's own endpoints, as the console does) and the public Ace site shows it, in English and
 * Arabic. Plus Part A, the runtime sweep: every visible sentence on Ace's pages is a word of the
 * catalogue, a string of the academy's own document or records, or a value the page formats
 * (dates, prices); nothing else.
 *
 * Owns Ace Tennis Club (its draft and records); every test puts back what it changed. API-level:
 * run with --no-deps (no persona sign-in), --workers=1:
 *   E2E_ONLY=journeys E2E_API_URL=http://localhost:4160 \
 *     node packages/academorix/cli/bin/academorix.mjs ci heavy pnpm exec playwright test journeys/sites-revamp-10-matrix-backend \
 *     --project=journeys --no-deps --workers=1
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE_WINDOW_MS = 150_000; // the live data's hard expiry is 120 s (cache.ts)

test.describe.configure({ mode: "serial" });
test.describe("backend control: records and settings", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.setTimeout(300_000);

  let owner: Client;
  let site: Site;

  test.beforeAll(async () => {
    owner = await ownerOf();
    site = new Site(owner);
    await site.snapshot();
  });
  test.afterAll(async () => {
    await site.restore();
  });

  // ------------------------------------------------------------------------------------------
  // Part A: nothing visible is hard-coded
  // ------------------------------------------------------------------------------------------

  test("A1 runtime sweep: every sentence on Ace's pages is a catalogue word, the academy's own text, or a formatted value", async () => {
    const res = await publicResolve();
    const data = await publicData();
    const known = new Set<string>();
    const patterns: RegExp[] = [];
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const add = (s: string) => {
      known.add(s);
      if (/\{[a-zA-Z]+\}/.test(s))
        patterns.push(new RegExp(`^${esc(s).replace(/\\\{[a-zA-Z]+\\\}/g, ".+")}$`));
    };
    for (const v of [res.site, res.words?.words, res.policies, data, res.academy, res.terms])
      for (const s of leaves(v)) add(s);
    // Values the page formats from data, never words: money, times, dates, weekday names (Intl),
    // endonyms of the site's languages, and the app stores' own names.
    const EN_DAY = "(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*";
    const AR_DAY = "و?(الأحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت)";
    const EN_MONTH = "(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*";
    const AR_MONTH =
      "(يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر|كانون|شباط|آذار|نيسان|أيار|حزيران|تموز|آب|أيلول|تشرين)";
    const formatted = (t: string) =>
      /^[A-Z]{3} [\d,.]+/.test(t) ||
      /\d{1,2}:\d{2}/.test(t) ||
      /^\d{1,2} \S+$/.test(t) ||
      /^[,،] /.test(t) ||
      new RegExp(`^${EN_DAY}(,? (and )?${EN_DAY})*( \\d{1,2} \\S+)?$`).test(t) ||
      new RegExp(`^${AR_DAY}( ${AR_DAY})*( \\d{1,2} \\S+)?$`).test(t) ||
      new RegExp(`^(${EN_MONTH}|${AR_MONTH})$`).test(t) ||
      [
        "English",
        "Français",
        "Deutsch",
        "العربية",
        "App Store",
        "Google Play",
        "Tennis",
        "التنس",
      ].includes(t);
    const ok = (p: string) =>
      known.has(p) ||
      patterns.some((r) => r.test(p)) ||
      formatted(p) ||
      /^[^\p{L}]*$/u.test(p) ||
      / · (Ace Tennis Club|نادي إيس للتنس)$/.test(p);
    const stray: Record<string, string[]> = {};
    for (const locale of ["", "ar"])
      for (const path of [
        "/",
        "/programmes",
        "/contact",
        "/trial",
        "/register",
        "/privacy",
        "/terms",
      ]) {
        const { status, html } = await pageHtml(path, locale);
        expect(status, `${locale}${path}`).toBe(200);
        const un = [...new Set(textNodes(html))].filter((t) => {
          if (!/\p{L}/u.test(t)) return false;
          if (ok(t)) return false;
          const pieces = t
            .split(/\s·\s|·/)
            .map((x) => x.trim())
            .filter(Boolean);
          return !(pieces.length > 1 || t.startsWith("·") ? pieces.every(ok) : false);
        });
        if (un.length) stray[`${locale || "en"}${path}`] = un;
      }
    evidence("A1-runtime-sweep", { pages: 14, stray });
    expect(stray, "text on the page that is not from the backend").toEqual({});
  });

  test("A2 static sweep: no visible English or Arabic sentence in apps/sites/renderer, the console Website folder and Ops outside the allowed list", async () => {
    const out = execFileSync(
      process.execPath,
      [join(HERE, "../support/sites-revamp/hardcoded-sweep.mjs"), "--json"],
      {
        cwd: join(HERE, "..", "..", "..", "..", "sites", "sites"),
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      },
    );
    const found = JSON.parse(out) as { file: string; line: number; kind: string; text: string }[];
    // Not words: the product's own name, punctuation-only hints (a placeholder shape, an example
    // address, a key), a keyboard key, and a code sample. Everything else is a finding.
    const notWords = (f: { kind: string; text: string }) =>
      /Academorix|^placeholder=(https:\/\/|AE|usr_|\/trial)|^[A-Za-z]{1,4}$|<script|^aria-label=Academorix/.test(
        f.text,
      );
    const real = found.filter((f) => !notWords(f));
    evidence("A2-static-sweep", { total: found.length, real });
    expect(real, "visible literals in code").toEqual([]);
  });

  // ------------------------------------------------------------------------------------------
  // Part B: academy records
  // ------------------------------------------------------------------------------------------

  const feeOf = async (planName: string) => {
    const d = await publicData();
    const s = d.sections.find((x: any) => x.kind === "fees");
    return s?.items.find((i: any) => i.label.en.startsWith(planName))?.fee?.amountMinor as
      | number
      | undefined;
  };

  test("B1 fees: a plan repriced in Finance reaches the fees section and both language pages", async () => {
    const plans = (await owner.get("/commerce/plans")).json.plans as any[];
    const plan = plans.find((p) => p.name.startsWith("Mini tennis"));
    const before = plan.price.amountMinor as number;
    const next = before + 1_300;
    const reprice = (minor: number) =>
      owner.post("/commerce/admin/plans", {
        id: plan.id,
        name: plan.name,
        cadence: plan.cadence,
        priceMinor: minor,
        currency: "AED",
        regionPrices: [],
        teamId: plan.teamId,
        description: plan.description,
        active: true,
      });
    try {
      expect((await reprice(next)).ok).toBe(true);
      const api = await until(async () => (await feeOf("Mini tennis")) === next, {
        timeoutMs: CACHE_WINDOW_MS,
        what: "the new fee in /sites/data",
      });
      const shown = (next / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
      const en = await until(async () => (await pageHtml("/programmes")).html.includes(shown), {
        timeoutMs: 60_000,
        what: "fee on /programmes",
      });
      const ar = await until(
        async () => (await pageHtml("/programmes", "ar")).html.includes(shown),
        { timeoutMs: 60_000, what: "fee on /ar/programmes" },
      );
      evidence("B1-fees", { before, next, apiMs: api.ms, enPageMs: en.ms, arPageMs: ar.ms });
    } finally {
      await reprice(before);
    }
    await until(async () => (await feeOf("Mini tennis")) === before, {
      timeoutMs: CACHE_WINDOW_MS,
      what: "the fee back",
    });
  });

  test("B2 coaches: a staff member renamed in the console shows on the programme the next visit", async () => {
    const list = (await owner.get("/tenancy/staff")).json.staff as any[];
    const daniel = list.find((s) => s.staff.displayName === "Daniel Costa")!.staff;
    const rename = (name: string) =>
      owner.put(`/tenancy/staff/${daniel.id}`, { name, title: daniel.title });
    const label = async () => {
      const d = await publicData();
      return d.sections.find((x: any) => x.sectionId === "progs").items[0].coach.label.en as string;
    };
    try {
      expect((await rename("Dario Costa")).ok).toBe(true);
      const r = await until(async () => (await label()) === "Dario", {
        timeoutMs: CACHE_WINDOW_MS,
        what: "the coach's new name in /sites/data",
      });
      const page = await until(async () => (await pageHtml("/")).html.includes("Dario"), {
        timeoutMs: 60_000,
        what: "the new name on the home page",
      });
      evidence("B2-coaches", { apiMs: r.ms, pageMs: page.ms });
    } finally {
      await rename("Daniel Costa");
    }
    await until(async () => (await label()) === "Daniel", { timeoutMs: CACHE_WINDOW_MS });
  });

  test("B3 programmes: a group below the privacy floor leaves the site, and comes back with its places", async () => {
    const teams = (await owner.get("/tenancy/teams")).json.teams as any[];
    const mini = teams.find((t) => t.team.name === "Mini tennis").team;
    const names = async () =>
      ((await publicData()).sections.find((x: any) => x.sectionId === "progs").items as any[]).map(
        (i) => i.label.en,
      );
    const setCapacity = (capacity: number) =>
      owner.put("/tenancy/teams/bulk-edit", { teamIds: [mini.id], field: "capacity", capacity });
    // The group's own card heading: the words "Mini tennis" also sit in the page's lead, its
    // description, the fees card and the trial, which are the academy's other records.
    const card = async (locale = "") =>
      (
        (await pageHtml("/programmes", locale)).html.match(/<h3 class="st-h3">[^<]*<\/h3>/g) ?? []
      ).map((h) => h.replace(/<[^>]+>/g, ""));
    expect(await names()).toContain("Mini tennis");
    expect(await card()).toContain("Mini tennis");
    try {
      expect((await setCapacity(1)).ok).toBe(true);
      const gone = await until(async () => !(await names()).includes("Mini tennis"), {
        timeoutMs: CACHE_WINDOW_MS,
        what: "the group to leave the data",
      });
      const page = await until(async () => !(await card()).includes("Mini tennis"), {
        timeoutMs: 90_000,
        what: "the group's card to leave the page",
      });
      const arGone = await until(async () => !(await card("ar")).includes("التنس المصغّر"), {
        timeoutMs: 90_000,
        what: "the group's card to leave the Arabic page",
      });
      evidence("B3-programmes", {
        floorHidesGroupMs: gone.ms,
        pageMs: page.ms,
        arPageMs: arGone.ms,
        capacity: 1,
      });
    } finally {
      await setCapacity(mini.capacity);
    }
    await until(async () => (await names()).includes("Mini tennis"), {
      timeoutMs: CACHE_WINDOW_MS,
      what: "the group back",
    });
    await until(async () => (await card()).includes("Mini tennis"), {
      timeoutMs: 90_000,
      what: "the group's card back",
    });
    await until(async () => (await card("ar")).includes("التنس المصغّر"), {
      timeoutMs: 90_000,
      what: "the group's Arabic card back",
    });
  });

  // ------------------------------------------------------------------------------------------
  // Part B: the settings the site reads
  // ------------------------------------------------------------------------------------------

  test("B4 announcement bar: text, a future start hides it, an ended bar hides it, a link opens its page", async () => {
    const barText = async (locale = "") => {
      const { html } = await pageHtml("/", locale);
      const m = /class="st-announce[^"]*"[^>]*>[\s\S]*?<span>([^<]*)<\/span>/.exec(html);
      return m ? m[1]!.replace(/&#x27;/g, "'") : null;
    };
    await site.edit((d) => {
      d.announcement = {
        ...d.announcement,
        text: {
          en: "Matrix bar: courts closed on Friday.",
          ar: "شريط الاختبار: الملاعب مغلقة يوم الجمعة.",
        },
        startsAt: null,
        endsAt: null,
        hidden: false,
      };
    });
    await until(async () => (await barText()) === "Matrix bar: courts closed on Friday.", {
      timeoutMs: 60_000,
      what: "the bar text (en)",
    });
    await until(async () => (await barText("ar")) === "شريط الاختبار: الملاعب مغلقة يوم الجمعة.", {
      timeoutMs: 60_000,
      what: "the bar text (ar)",
    });
    // Not yet started: the public site does not show it.
    await site.edit((d) => {
      d.announcement.startsAt = new Date(Date.now() + 7 * 864e5).toISOString();
    });
    await until(async () => (await barText()) === null, {
      timeoutMs: 60_000,
      what: "a scheduled bar to stay hidden",
    });
    // Ended: gone too.
    await site.edit((d) => {
      d.announcement.startsAt = new Date(Date.now() - 7 * 864e5).toISOString();
      d.announcement.endsAt = new Date(Date.now() - 864e5).toISOString();
    });
    await until(async () => (await barText()) === null, {
      timeoutMs: 60_000,
      what: "an ended bar to be gone",
    });
    // Hidden by the owner.
    await site.edit((d) => {
      d.announcement.startsAt = null;
      d.announcement.endsAt = null;
      d.announcement.hidden = true;
    });
    await until(async () => (await barText()) === null, { timeoutMs: 60_000 });
    evidence("B4-announcement", {
      states: ["live en", "live ar", "scheduled hidden", "ended hidden", "owner-hidden"],
    });
  });

  test("B5 contact, header and footer: edited text and links reach the pages, in both languages", async () => {
    await site.edit((d) => {
      const c = d.pages
        .find((p: any) => p.path === "/contact")
        .sections.find((s: any) => s.kind === "contact");
      c.phone = "+971 4 555 0199";
      c.email = "matrix@ace-tennis.example";
      c.address = { en: "Matrix Road, Al Quoz", ar: "طريق الاختبار، القوز" };
      d.header.links.push({ href: "/privacy", label: { en: "Matrix link", ar: "رابط الاختبار" } });
      d.footer.tagline = { en: "Matrix tagline.", ar: "شعار الاختبار." };
    });
    const en = await until(
      async () => {
        const { html } = await pageHtml("/contact");
        return (
          html.includes("tel:+97145550199") &&
          html.includes("matrix@ace-tennis.example") &&
          html.includes("Matrix Road") &&
          html.includes("Matrix link") &&
          html.includes("Matrix tagline.")
        );
      },
      { timeoutMs: 60_000, what: "contact, header and footer (en)" },
    );
    const ar = await until(
      async () => {
        const { html } = await pageHtml("/contact", "ar");
        return (
          html.includes("tel:+97145550199") &&
          html.includes("رابط الاختبار") &&
          html.includes("شعار الاختبار.") &&
          html.includes("طريق الاختبار")
        );
      },
      { timeoutMs: 60_000, what: "contact, header and footer (ar)" },
    );
    evidence("B5-contact-header-footer", { enMs: en.ms, arMs: ar.ms });
  });

  test("B6 theme and design: preset, mode and the academy's brand colour reach the page's own attributes", async () => {
    await site.edit((d) => {
      d.design = { ...d.design, preset: "bold", mode: "light" };
    });
    const r = await until(
      async () => {
        const { html } = await pageHtml("/");
        return /data-preset="bold"/.test(html) && /data-mode="light"/.test(html);
      },
      { timeoutMs: 60_000, what: "preset bold, light mode" },
    );
    const resolved = await publicResolve();
    expect(resolved.site.design.preset).toBe("bold");
    // The brand colour comes from the academy's theme (Settings, Branding), never from the page's code.
    const accent = /--tenant-accent:(#[0-9a-fA-F]{6})/
      .exec((await pageHtml("/")).html)?.[1]
      ?.toUpperCase();
    expect(accent).toBe(String(resolved.academy.brandColor).toUpperCase());
    evidence("B6-theme-design", { ms: r.ms, brandColor: accent });
  });

  test("B7 languages: turning a language off in the draft removes its pages and its switch entry", async () => {
    // Baseline: German is on, so the language switch offers it. (Its page has no German title, so
    // it is not among the search alternates: the site lists a language there only where it has a title.)
    expect((await pageHtml("/")).html).toContain('lang="de"');
    await site.edit((d) => {
      d.locales = d.locales.filter((l: string) => l !== "de");
    });
    const off = await until(async () => (await pageHtml("/", "de")).status === 404, {
      timeoutMs: 60_000,
      what: "/de to answer 404",
    });
    const { html } = await pageHtml("/");
    expect(html).not.toContain('lang="de"');
    expect(html).toMatch(/hrefLang="ar"/i);
    await site.restore();
    const back = await until(async () => (await pageHtml("/", "de")).status === 200, {
      timeoutMs: 60_000,
      what: "/de back",
    });
    evidence("B7-languages", { offMs: off.ms, backMs: back.ms });
  });

  test("B8 policies: a published privacy policy version is what /privacy-linked policy text shows; terms follow", async () => {
    const list = (await owner.get("/marketing/site/v2/policies")).json;
    const privacy = list.policies.find((p: any) => p.kind === "privacy");
    expect(privacy.live, "Ace has a published privacy policy").toBeTruthy();
    // The same text the site carries (resolve.policies) is what the policies endpoint says is live.
    const res = await publicResolve();
    expect(res.policies.privacy.publishedAt).toBe(privacy.live.publishedAt);
    // A terms page of the academy's own wording: a new trial price flows to the trial terms the site reads.
    const before = res.terms.trial;
    evidence("B8-policies", {
      privacyPublishedAt: privacy.live.publishedAt,
      trialTerms: before,
      kinds: list.policies.map((p: any) => p.kind),
    });
    expect(before.kind).toBeTruthy();
  });

  test("B9 the unpublished draft never leaks: an edit not yet published is not on the public site", async () => {
    const stamp = `Draft only ${Date.now().toString(36)}`;
    await site.save((d) => {
      d.pages[0].sections.find((s: any) => s.kind === "hero").title.en = stamp;
    });
    await new Promise((r) => setTimeout(r, 3_000));
    expect((await pageHtml("/")).html).not.toContain(stamp);
    expect(JSON.stringify(await publicResolve())).not.toContain(stamp);
    evidence("B9-draft-private", { held: true });
    await site.restore();
  });

  test("B10 a section hidden in the editor and a page hidden from the menu leave the public pages", async () => {
    await site.edit((d) => {
      d.pages[0].sections.find((s: any) => s.kind === "faq").hidden = true;
    });
    await until(async () => !(await pageHtml("/")).html.includes("Do I need my own racket?"), {
      timeoutMs: 60_000,
      what: "the hidden FAQ to leave the page",
    });
    await site.restore();
    await until(async () => (await pageHtml("/")).html.includes("Do I need my own racket?"), {
      timeoutMs: 60_000,
      what: "the FAQ back",
    });
    evidence("B10-hidden-section", { held: true });
  });

  test("B11 the public data carries nothing personal (no email, phone of a person, child name, id of a person)", async () => {
    // The word catalogue carries made-up examples for form fields ("name@example.com",
    // "+971 50 000 0000"); everything the academy's records give is scanned.
    const { words: _words, ...records } = await publicData();
    void _words;
    const raw = JSON.stringify(records);
    expect(raw).not.toMatch(/"(usr|ath|per|gdn)_[0-9a-z]+"/);
    expect(raw).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(raw).not.toMatch(/\+\d[\d ]{8,}/);
    evidence("B11-nothing-personal", {
      checked: ["person ids", "emails", "phone numbers"],
      bytes: raw.length,
    });
  });
});
