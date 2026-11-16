#!/usr/bin/env node
/**
 * Writes the add-on pages' words from the design lane's content files.
 *
 *   node scripts/land-addons-docs.mjs [content-dir]
 *
 * Reads `<content-dir>/<slug>.json` for the sixteen add-ons (default: the design lane's folder
 * `academorix-design-canvases/landing-addons-canvas/content`), normalises the words every page
 * shares (name, headline, sentence, needs, questions, related, closing, feature rows) and writes
 *
 *   lib/marketing/content/docs/land/addons.ts          the typed words, committed
 *   scripts/land-addons-price-report.json              every difference with the price book
 *
 * Prices are never copied: the page's capsule and table are written from the price book by
 * `docs/land/addons-prices.ts` when the snapshot is built. The content files' own price lines are
 * only compared with it here; the report lists each difference for the design lane to correct.
 *
 * A re-delivery of the content files is a re-run of this script. The page-specific frames of a page
 * drawn from its board (the payslips of Payroll and WPS) are written in PAGE below, from the board.
 * A new page converter goes in PAGE as well; a page without one gets the generic sections.
 */
import "../../../tools/scripts/ts-resolve.mjs";

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIR =
  "/Users/akouta/Projects/figentra/academorix-design-canvases/landing-addons-canvas/content";
const DIR = resolve(process.argv[2] ?? DEFAULT_DIR);
const OUT = resolve(HERE, "../lib/marketing/content/docs/land/addons.ts");
const REPORT = resolve(HERE, "land-addons-price-report.json");

const prices = await import("../lib/marketing/content/docs/land/addons-prices.ts");
const { ADDON_SLUGS } = prices;

/** A related slug in a content file that is not a page's slug. */
const SLUG_ALIAS = { "branded-app": "store-app", "payroll-and-wps": "payroll-wps" };

const str = (v) => (typeof v === "string" ? v.trim() : "");
const fix = (s) => str(s).replace(/\s+/g, " ");

/** A needs box that was copied as text with the plan chips glued on ("…plan. StarterProBusiness"). */
const stripPlanTail = (s) => fix(s).replace(/\s*(Starter|Pro|Business|Enterprise){2,}\s*$/u, "");

function normaliseNeeds(raw) {
  const warnings = [];
  const out = {};
  if (Array.isArray(raw)) {
    // The three boxes copied as text (plan, steps, who can do what): only the plan box is clean.
    out.heading = "";
    out.plan = { title: fix(raw[0]?.title) || "A plan", text: stripPlanTail(raw[0]?.text) };
    warnings.push(
      "needs is three flat text boxes in this file: only the plan box was kept; the steps and the who-can-do-what box need the page's own section (see needsRaw)",
    );
    out.needsRaw = raw.slice(1).map((b) => ({ title: fix(b?.title), text: fix(b?.text) }));
    return { needs: out, warnings };
  }
  out.heading = fix(raw.heading);
  const plan = raw.plan ?? raw.planText;
  out.plan =
    typeof plan === "string"
      ? { title: "A plan", text: stripPlanTail(raw.planText ?? plan) }
      : { title: fix(plan?.title) || "A plan", text: stripPlanTail(plan?.text) };
  // Operations, Shop and Showcase carry "Any plan" in `plan` and the sentence in `planText`.
  if (typeof raw.planText === "string") out.plan.text = stripPlanTail(raw.planText);
  const steps = raw.steps;
  if (Array.isArray(steps))
    out.steps = {
      title: steps.length === 3 ? "Set up in three steps" : "Set up",
      items: steps.map((s) => ({ title: fix(s.title), text: fix(s.text) })),
    };
  else if (steps?.items)
    out.steps = {
      title: fix(steps.title),
      items: steps.items.map((s) => ({ title: fix(s.title), text: fix(s.text) })),
    };
  const who = raw.whoCanSee ?? raw.whoSees ?? raw.whoSeesWhat;
  if (Array.isArray(who))
    out.third = {
      title: "Who can see what",
      rows: who.map((r) => ({
        what: fix(r.what ?? r.title),
        who: fix(r.who ?? r.text),
      })),
    };
  else if (raw.third?.items)
    out.third = {
      title: fix(raw.third.title),
      rows: raw.third.items.map((r) => ({ what: fix(r.title), who: fix(r.text) })),
    };
  return { needs: out, warnings };
}

function normaliseFeatures(j) {
  if (!Array.isArray(j.features)) return [];
  return j.features
    .map((f) => ({
      label: fix(f.label ?? f.kicker),
      title: fix(f.headline ?? f.title),
      ...(f.headlineEmphasis ? { titleMark: fix(f.headlineEmphasis) } : {}),
      body: fix(f.text ?? f.body),
      points: (f.points ?? f.checks ?? []).map(fix),
      ...(f.caption ? { caption: fix(f.caption) } : {}),
    }))
    .filter((f) => f.title);
}

/* ─── the page-specific frames drawn on a board (not in the content file) ──────────────────────── */

const PAGE = {
  /** LandAddOnDetailP1 / P2: the payslips, the ledger and the earlier runs as the board draws them. */
  "payroll-wps": (j) => ({
    hero: {
      stamp: {
        title: "WPS file ready",
        people: j.signature.run.people,
        text: "people. Bank details are never recorded.",
      },
      alt: "Four November payslips fanned out like cards: Omar Haddad AED 13,960.00, Dr Leila Farouk AED 11,833.33, Noor Kareem AED 5,000.00 and Sara Nasser AED 4,740.00, each with a masked bank line such as AE33 •••• 8812, and a WPS file ready stamp for 14 people",
      payslips: [
        slip(
          "Omar Haddad",
          "Head coach · Downtown Sports Park",
          "AED 13,960.00",
          "AED 11,500.00",
          "AED 2,460.00",
          "AED 0.00",
          "AE33 •••• 8812",
          "MOL •••• 0050",
        ),
        slip(
          "Dr Leila Farouk",
          "Medical staff · Downtown Sports Park",
          "AED 11,833.33",
          "AED 12,500.00",
          "AED 0.00",
          "AED 666.67",
          "AE19 •••• 6604",
          "MOL •••• 3321",
        ),
        slip(
          "Noor Kareem",
          "Front desk · Downtown Sports Park",
          "AED 5,000.00",
          "AED 5,500.00",
          "AED 0.00",
          "AED 500.00",
          "AE68 •••• 0417",
          "MOL •••• 7720",
        ),
        slip(
          "Sara Nasser",
          "Coach · Marina Aquatics Centre",
          "AED 4,740.00",
          "AED 0.00",
          "AED 4,740.00",
          "AED 0.00",
          "AE51 •••• 2290",
          "MOL •••• 1187",
        ),
      ],
    },
    run: {
      label: "Pay run",
      title: fix(j.features[0].headline),
      titleMark: fix(j.features[0].headlineEmphasis),
      run: {
        id: j.signature.run.id,
        title: j.signature.run.title,
        people: j.signature.run.people,
        peopleWord: "people",
        net: j.signature.run.net,
        bankLine: j.signature.run.bankLine,
        payslip: j.signature.run.payslip,
      },
      moves: j.signature.moves.map((m, i) => ({
        step: m.step,
        move: `Move ${i + 1}`,
        who: m.who,
        text: m.text,
      })),
      audit: {
        title: "Export November pay",
        meta: `${j.signature.run.id} · ${j.signature.run.people} people · ${j.signature.run.net} net`,
        fileLabel: "File",
        file: "UAE WPS salary file (SIF)",
        reasonLabel: "Reason",
        reason: "November salaries, upload to the bank portal today",
        note: j.signature.audit,
      },
      alt: `One pay run, ${j.signature.run.id}, moving along four steps: Drafted, Approved, Exported, Paid. Its payslip shows the masked bank line ${j.signature.run.bankLine}.`,
      auditAlt:
        "The export dialog for November pay: the UAE WPS salary file chosen, a reason entered, and the audit line that records who, which file and how many people but never the bank details",
    },
    ledger: {
      label: "Payslips",
      title: fix(j.features[1].headline),
      titleMark: fix(j.features[1].headlineEmphasis),
      body: fix(j.features[1].text),
      checks: j.features[1].points.map(fix),
      columns: {
        person: "Person",
        base: "Base",
        session: "Session pay",
        deductions: "Deductions",
        net: "Net",
        bank: "Bank",
      },
      rows: [
        {
          initials: "OH",
          name: "Omar Haddad",
          role: "Head coach · Downtown Sports Park",
          base: "AED 11,500.00",
          session: "AED 2,460.00",
          sessionNote: "18 sessions, 2 matches",
          deductions: "None",
          net: "AED 13,960.00",
          bank: "AE33 •••• 8812",
          mol: "MOL •••• 0050",
        },
        {
          initials: "SN",
          name: "Sara Nasser",
          role: "Coach · Marina Aquatics Centre",
          base: "None",
          session: "AED 4,740.00",
          sessionNote: "42 sessions, commission",
          deductions: "None",
          net: "AED 4,740.00",
          bank: "AE51 •••• 2290",
          mol: "MOL •••• 1187",
        },
        {
          initials: "LF",
          name: "Dr Leila Farouk",
          role: "Medical staff · Downtown Sports Park",
          base: "AED 12,500.00",
          session: "None",
          deductions: "-AED 666.67",
          net: "AED 11,833.33",
          bank: "AE19 •••• 6604",
          mol: "MOL •••• 3321",
        },
      ],
      total: {
        label: "14 people",
        note: "2 shown · base is salary and allowances",
        deductions: "AED 1,566.67",
        net: j.signature.run.net,
        gross: "Gross AED 75,300.00",
      },
      runs: [
        {
          id: "PR-2026-10",
          paid: "Paid 30 Oct",
          net: "AED 72,610.00",
          period: "October 2026 · 14 people",
          file: "WPS file, Yusuf Salem, 27 Oct",
        },
        {
          id: "PR-2026-09",
          paid: "Paid 30 Sep",
          net: "AED 69,980.00",
          period: "September 2026 · 13 people",
          file: "WPS file, Yusuf Salem, 28 Sep",
        },
        {
          id: "PR-2026-08",
          paid: "Paid 31 Aug",
          net: "AED 66,900.00",
          period: "August 2026 · 13 people",
          file: "WPS file, Yusuf Salem, 27 Aug",
        },
      ],
      alt: "The November pay run ledger: Omar Haddad AED 13,960.00, and Sara Nasser AED 4,740.00, each with a masked bank line, and a total of 14 people at AED 73,733.33 net",
    },
  }),
};

function slip(name, role, net, fixed, session, ded, bank, mol) {
  return {
    name,
    role,
    net,
    period: "Payslip, November 2026",
    lines: [
      { label: "Fixed pay", value: fixed },
      { label: "Session and match pay", value: session },
      { label: "Deductions", value: ded },
      { label: "Net pay", value: net, total: true },
    ],
    bank,
    mol,
  };
}

/**
 * Sentences of a content file that quote a price the price book does not hold. Shop and Operations
 * are not priced there (their capsule and table say "Price shown at checkout"), so the content
 * files' "AED 99.00 / AED 79.00 a month on Starter and Pro" is replaced by the same fact without
 * the figure, here at the source. The difference stays in the price report for the design lane.
 */
const SOURCE_FIXES = {
  shop: [
    [
      "On Starter and Pro, Shop is AED 99.00 a month. On Business and Enterprise it is included.",
      "On Business and Enterprise it is included. On Starter and Pro its price is shown at checkout.",
    ],
    [
      "It is AED 99.00 a month on Starter and Pro, and included on Business and Enterprise.",
      "It is included on Business and Enterprise, and on Starter and Pro its price is shown at checkout.",
    ],
  ],
  operations: [
    [
      "On Starter and Pro, Operations is AED 79.00 a month. On Business and Enterprise it is included.",
      "On Business and Enterprise it is included. On Starter and Pro its price is shown at checkout.",
    ],
    [
      "It is AED 79.00 a month on Starter and Pro, and included on Business and Enterprise.",
      "It is included on Business and Enterprise, and on Starter and Pro its price is shown at checkout.",
    ],
  ],
};
const sourceFix = (slug, t) => (SOURCE_FIXES[slug] ?? []).reduce((a, [f, r]) => a.replace(f, r), t);

/* ─── read the content files ───────────────────────────────────────────────────────────────────── */

const words = [];
const report = {};
const FALLBACK_STATUS = { live: "live", beta: "beta", coming: "coming" };

for (const slug of ADDON_SLUGS) {
  const file = resolve(DIR, `${slug}.json`);
  if (!existsSync(file)) throw new Error(`missing content file ${file}`);
  const j = JSON.parse(readFileSync(file, "utf8"));
  const name = fix(j.title ?? j.name);
  const status = FALLBACK_STATUS[j.status ?? j.state] ?? "coming";
  const { needs, warnings } = normaliseNeeds(j.needs ?? {});
  if (needs.plan) needs.plan.text = sourceFix(slug, needs.plan.text);
  const questions = (j.questions ?? j.faq ?? []).map((x) => ({
    q: fix(x.q),
    a: sourceFix(slug, fix(x.a)),
  }));
  const closingRaw = j.closing;
  const closing = closingRaw
    ? {
        headline: fix(closingRaw.headline ?? closingRaw.heading),
        ...(closingRaw.headlineEmphasis ? { emphasis: fix(closingRaw.headlineEmphasis) } : {}),
        text: fix(closingRaw.text),
      }
    : undefined;
  const w = {
    slug,
    name,
    fallbackStatus: status,
    headline: fix(j.headline),
    ...(j.headlineEmphasis ? { emphasis: fix(j.headlineEmphasis) } : {}),
    sentence: fix(j.sentence),
    features: slug in PAGE ? [] : normaliseFeatures(j),
    needs,
    questions,
    related: (j.related ?? []).map((r) => SLUG_ALIAS[r] ?? r),
    ...(closing ? { closing } : {}),
    ...(slug in PAGE ? { page: PAGE[slug](j) } : {}),
  };
  if (!w.headline || !w.sentence) warnings.push("headline or sentence missing in the content file");
  words.push(w);

  /* ── the price report ─────────────────────────────────────────────────────────────────────── */
  const diffs = [];
  const known = prices.knownAmounts(slug);
  const caps = prices.capsuleOf(slug);
  const table = prices.tableOf(slug);
  const amountsOf = (text) =>
    [...String(text).matchAll(/(?:AED\s)?\d(?:[\d,]*\d)?(?:\.\d+)?/g)].map((m) =>
      m[0].replace(/^AED\s/, ""),
    );
  for (const line of j.priceLines ?? []) {
    const bad = amountsOf(line).filter((a) => !known.has(a));
    if (bad.length) diffs.push({ where: "priceLines", text: line, notInPriceBook: bad });
  }
  // The table: compare row by row (by label, else by position), cell by cell.
  const planNames = table.columns;
  const jrows = j.priceByPlan?.rows ?? [];
  const cellsOfJson = (r) => (Array.isArray(r.cells) ? r.cells : planNames.map((p) => r[p] ?? ""));
  jrows.forEach((r, i) => {
    const mine = table.rows.find((x) => x.label === r.label) ?? table.rows[i];
    if (!mine)
      return diffs.push({
        where: "priceByPlan",
        row: r.label,
        note: "no such row in the price book's table",
      });
    const theirs = cellsOfJson(r);
    planNames.forEach((p, k) => {
      const a = String(theirs[k] ?? "")
        .trim()
        .toLowerCase();
      const b = String(mine.cells[k]?.text ?? "")
        .trim()
        .toLowerCase();
      if (a !== b)
        diffs.push({
          where: "priceByPlan",
          row: r.label,
          plan: p,
          contentFile: theirs[k],
          priceBook: mine.cells[k]?.text,
        });
    });
  });
  if (jrows.length && jrows.length !== table.rows.length)
    diffs.push({
      where: "priceByPlan",
      note: `${jrows.length} rows in the content file, ${table.rows.length} from the price book`,
    });
  // Every amount quoted anywhere else in the words (questions, needs, closing).
  const rest = JSON.stringify({
    q: j.questions ?? j.faq,
    n: j.needs,
    c: j.closing,
    f: j.features,
    s: j.sentence,
  });
  const stray = [
    ...new Set(amountsOf(rest).filter((a) => /^\d[\d,]*\.\d\d$/.test(a) || /AED/.test(a))),
  ].filter((a) => !known.has(a));
  if (stray.length)
    diffs.push({
      where: "text",
      note: "amounts quoted in the page's words that the price book does not give for this add-on",
      amounts: stray,
    });
  report[slug] = {
    status: {
      contentFile: j.status ?? j.state,
      priceBook: prices.statusOf(slug, FALLBACK_STATUS[j.status ?? j.state] ?? "coming"),
      decidedBy: prices.statusSource(slug),
    },
    capsule: caps,
    differences: diffs,
    warnings,
  };
}

/* ─── write ─────────────────────────────────────────────────────────────────────────────────────── */

const header = `/**
 * GENERATED by \`scripts/land-addons-docs.mjs\` from the design lane's add-on content files
 * (\`academorix-design-canvases/landing-addons-canvas/content/<slug>.json\`). Do not edit by hand:
 * change the content files (or the script) and run it again. Committed so a build needs neither.
 *
 * The words only. Prices are never here: the price capsule, the "Price by plan" table and the
 * status come from the price book when the documents are built (\`./addons-prices.ts\`,
 * \`./addons-build.ts\`).
 */
import { buildAddOnDocs, type AddOnWords } from "./addons-build";
import type { AnyDoc } from "../../schema";

export const WORDS: readonly AddOnWords[] = ${JSON.stringify(words, null, 2)};

export const DOCS: AnyDoc[] = buildAddOnDocs(WORDS);
`;
writeFileSync(OUT, header);
writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`);

const total = Object.values(report).reduce((n, r) => n + r.differences.length, 0);
console.log(`wrote ${OUT}`);
console.log(`wrote ${REPORT}: ${total} difference(s) with the price book`);
for (const [slug, r] of Object.entries(report))
  if (r.differences.length || r.warnings.length)
    console.log(
      `  ${slug}: ${r.differences.length} difference(s), ${r.warnings.length} warning(s)`,
    );
