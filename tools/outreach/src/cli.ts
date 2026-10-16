#!/usr/bin/env node
/**
 * Figentra file contract:
 * Purpose: the `outreach` CLI: validate, segment, email (Resend drafts, never sent), whatsapp (click-to-chat
 *          page), calls (printable sheet). It reads the contact list from outside the repo and prints counts
 *          only; it must never print a row, a name, an address or a number.
 * Scope: tools/outreach
 * Owner: docs-governance
 * Secrets: reads RESEND_MARKETING_API_KEY from the environment (injected by tools/scripts/mcp.sh from
 *          Infisical /agents); never prints or stores it.
 *
 *   node src/cli.ts validate
 *   node src/cli.ts segment
 *   tools/scripts/mcp.sh node tools/outreach/src/cli.ts email --segment owners-AE-en-opt_in --from "…"
 *   node src/cli.ts whatsapp [--segment <key>]
 *   node src/cli.ts calls [--top 40]
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  clean,
  FIELDS,
  isBusinessEmail,
  readOptOuts,
  segmentKey,
  toCsv,
  type Contact,
} from "./contacts.ts";
import { emailTexts, loadEmails, loadWhatsApp, placeholders, renderEmailHtml } from "./copy.ts";
import { callSheet, whatsappEligible, whatsappPage } from "./pages.ts";
import { pushSegment } from "./resend.ts";

const out = (s = "") => process.stdout.write(s + "\n");
const REPO = resolve(new URL("../../..", import.meta.url).pathname);

export function paths(env: NodeJS.ProcessEnv = process.env) {
  const dir = resolve(env.OUTREACH_DIR ?? join(homedir(), ".config/academorix/outreach"));
  if (!relative(REPO, dir).startsWith("..")) {
    throw new Error(
      "OUTREACH_DIR is inside the repository. The contact list must live outside it.",
    );
  }
  return {
    dir,
    csv: join(dir, "contacts.csv"),
    optOuts: join(dir, "optouts.txt"),
    out: join(dir, "out"),
  };
}

/** Writes a private file (0600) into the out folder (0700). */
function writePrivate(dir: string, name: string, data: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, name);
  writeFileSync(file, data, { mode: 0o600 });
  chmodSync(file, 0o600);
  return file;
}

function load(p: ReturnType<typeof paths>) {
  if (!existsSync(p.csv)) {
    out(`No contact list at ${p.csv}.`);
    out(
      "Place it there (folder chmod 700, file chmod 600) and run again. See docs/runbooks/outreach.md.",
    );
    return null;
  }
  if (statSync(p.dir).mode & 0o077)
    console.warn(`warning: ${p.dir} is open to others; run chmod 700`);
  if (statSync(p.csv).mode & 0o077)
    console.warn(`warning: contacts.csv is open to others; run chmod 600`);
  return clean(readFileSync(p.csv, "utf8"), readOptOuts(p.optOuts));
}

const fmt = (r: Record<string, number>) =>
  Object.entries(r)
    .sort()
    .map(([k, v]) => `${k} ${v}`)
    .join(" · ");

function bySegment(contacts: Contact[]): Map<string, Contact[]> {
  const m = new Map<string, Contact[]>();
  for (const c of contacts) m.set(segmentKey(c), [...(m.get(segmentKey(c)) ?? []), c]);
  return new Map([...m].sort(([a], [b]) => a.localeCompare(b)));
}

function validate(p: ReturnType<typeof paths>): number {
  const res = load(p);
  if (!res) return 0;
  const { report: r, mapping } = res;
  out("Header mapping:");
  // An unmapped header is shown by position only: a file without a header row would otherwise print a person.
  mapping.forEach((m, i) =>
    out(
      `  column ${i + 1}${m.field ? ` ${JSON.stringify(m.header)} → ${m.field}` : " → (ignored)"}`,
    ),
  );
  const missing = FIELDS.filter((f) => !mapping.some((m) => m.field === f));
  if (missing.length) out(`  no column for: ${missing.join(", ")}`);
  out();
  out(
    `Rows ${r.rows} · kept ${r.kept} · duplicates merged ${r.duplicatesMerged} · opted out dropped ${r.optedOutDropped}`,
  );
  out(`Email: valid ${r.emailValid} · invalid ${r.emailInvalid} · missing ${r.emailMissing}`);
  out(
    `Phone (E.164): valid ${r.phoneValid} · invalid ${r.phoneInvalid} · missing ${r.phoneMissing}`,
  );
  out(
    `No usable channel: ${r.noChannel} · country inferred from phone: ${r.countryInferredFromPhone}`,
  );
  out(
    `Gaps: role ${r.gaps.role} · country ${r.gaps.country} · consent ${r.gaps.consent} (treated as none) · language ${r.gaps.language} (treated as en) · first name ${r.gaps.name} · directory/group name ${r.gaps.sourceDetail}`,
  );
  out(`Source: ${fmt(r.bySource)}`);
  out(
    `Directory contacts with a personal (free-mail) address, never emailed: ${r.personalEmailOnDirectory}`,
  );
  out(`Role: ${fmt(r.byRole)}`);
  out(`Country: ${fmt(r.byCountry)}`);
  out(`Language: ${fmt(r.byLanguage)}`);
  out(`Consent: ${fmt(r.byConsent)}`);
  return 0;
}

function segment(p: ReturnType<typeof paths>): number {
  const res = load(p);
  if (!res) return 0;
  const dir = join(p.out, "segments");
  const index: Record<string, { contacts: number; email: number; phone: number }> = {};
  for (const [key, cs] of bySegment(res.contacts)) {
    const rows = cs.map((c) => [
      c.name,
      c.role ?? "",
      c.academy,
      c.city,
      c.country ?? "",
      c.email ?? "",
      c.phone ?? "",
      c.language ?? "",
      c.source,
      c.sourceDetail,
      c.consent ?? "",
      c.notes,
    ]);
    writePrivate(dir, `${key}.csv`, toCsv([[...FIELDS], ...rows]));
    index[key] = {
      contacts: cs.length,
      email: cs.filter((c) => c.email).length,
      phone: cs.filter((c) => c.phone).length,
    };
  }
  writePrivate(dir, "segments.json", JSON.stringify(index, null, 2) + "\n");
  out(`Segments written to ${dir} (audience-source-country-language-consent):`);
  for (const [k, v] of Object.entries(index))
    out(`  ${k}: ${v.contacts} (email ${v.email}, phone ${v.phone})`);
  return 0;
}

async function email(p: ReturnType<typeof paths>, args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      segment: { type: "string" },
      from: { type: "string" },
      "reply-to": { type: "string" },
    },
  });
  const key = values.segment;
  if (!key) {
    out(
      "Missing --segment <audience-source-country-language-consent>, e.g. owners-directory-AE-en-none. Run `segment` to list them.",
    );
    return 0;
  }
  const [aud, source, , lang = "en", consent = "none"] = key.split("-");
  // Without consent, only directory contacts are emailed (one note, one follow-up); group-harvested
  // contacts are reached in the group itself or by one hand-sent WhatsApp opener.
  const cold = consent === "none";
  if (cold && source !== "directory") {
    out(
      `No email for ${source} contacts without consent (docs/runbooks/outreach.md). Nothing to do.`,
    );
    return 0;
  }
  const file = loadEmails();
  const steps = cold ? ["d1", "d2"] : ["s1", "s2", "s3"];
  const emails = file.emails.filter(
    (e) => steps.includes(e.id) && e.lang === lang && (e.audience === aud || e.audience === "all"),
  );
  if (emails.length !== steps.length) {
    out(`No copy for segment ${key} (expected steps ${steps.join(", ")} in ${lang}).`);
    return 1;
  }
  const previewDir = join(p.out, "email-preview");
  for (const e of emails) writePrivate(previewDir, `${key}-${e.id}.html`, renderEmailHtml(file, e));
  out(`Previews: ${previewDir}/${key}-*.html`);

  const missing: string[] = [];
  const unresolved = placeholders(...emails.flatMap((e) => emailTexts(file, e)));
  if (unresolved.length)
    missing.push(`fill in apps/reels/content/outreach/cold-email.json: ${unresolved.join(", ")}`);
  if (!process.env.RESEND_MARKETING_API_KEY) {
    missing.push(
      "RESEND_MARKETING_API_KEY (a human adds it to Infisical /agents; run through tools/scripts/mcp.sh)",
    );
  }
  if (!values.from)
    missing.push('--from "Academorix <hello@news.academorix.com>" (a verified sending subdomain)');
  const res = load(p);
  if (!res) return 0;
  const contacts = res.contacts
    .filter((c) => segmentKey(c) === key && c.email && (!cold || isBusinessEmail(c.email)))
    .map((c) => ({
      email: c.email ?? "",
      firstName: c.firstName,
      properties: Object.fromEntries(
        [
          ["academy", c.academy],
          ["listed_in", c.sourceDetail],
        ].filter(([, v]) => v),
      ),
    }));
  out(
    `Segment ${key}: ${contacts.length} contacts with a${cold ? " business" : "n"} email; drafts: ${emails.map((e) => e.id).join(", ")}`,
  );
  if (missing.length) {
    out("Not pushed to Resend. Missing:");
    for (const m of missing) out(`  - ${m}`);
    return 0;
  }
  if (!contacts.length) return 0;
  const result = await pushSegment({
    apiKey: process.env.RESEND_MARKETING_API_KEY ?? "",
    segmentName: `outreach-${key}`,
    from: values.from ?? "",
    ...(values["reply-to"] ? { replyTo: values["reply-to"] } : {}),
    contacts,
    drafts: emails.map((e) => ({
      name: `outreach ${key} ${e.id}`,
      subject: e.subject,
      html: renderEmailHtml(file, e),
    })),
  });
  out(`Resend segment ${result.segmentCreated ? "created" : "reused"}: ${result.segmentId}`);
  out(
    `Contacts: new ${result.contactsCreated} · already there ${result.contactsExisting} · failed ${result.contactsFailed}`,
  );
  for (const d of result.drafts) out(`Draft ${d.name}: ${d.skipped ? "exists, skipped" : d.id}`);
  out(
    "Nothing was sent. Review each draft in Resend and send it by hand on schedule (docs/runbooks/outreach.md).",
  );
  return 0;
}

function whatsapp(p: ReturnType<typeof paths>, args: string[]): number {
  const { values } = parseArgs({ args, options: { segment: { type: "string" } } });
  const copy = loadWhatsApp();
  const strings = (o: unknown): string[] =>
    typeof o === "string" ? [o] : Object.values(o as object).flatMap(strings);
  const unresolved = placeholders(...strings([copy.link, copy.openers, copy.followUps]));
  if (unresolved.length) {
    out(`Fill in apps/reels/content/outreach/whatsapp-1to1.json first: ${unresolved.join(", ")}`);
    return 0;
  }
  const res = load(p);
  if (!res) return 0;
  const cs = values.segment
    ? res.contacts.filter((c) => segmentKey(c) === values.segment)
    : res.contacts;
  const today = new Date().toISOString().slice(0, 10);
  const file = writePrivate(p.out, "whatsapp.html", whatsappPage(cs, copy, today));
  out(
    `WhatsApp page: ${file} (${cs.filter(whatsappEligible).length} contacts: group openers once, plus those who said yes; directory-only numbers left out). Open it in a browser.`,
  );
  return 0;
}

function calls(p: ReturnType<typeof paths>, args: string[]): number {
  const { values } = parseArgs({ args, options: { top: { type: "string", default: "40" } } });
  const res = load(p);
  if (!res) return 0;
  const today = new Date().toISOString().slice(0, 10);
  const top = Math.max(1, Number(values.top) || 40);
  const file = writePrivate(p.out, "calls.html", callSheet(res.contacts, top, today));
  out(
    `Call sheet: ${file} (owners first, then by city; consent=none left out). Print it from the browser.`,
  );
  return 0;
}

export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const p = paths();
  switch (cmd) {
    case "validate":
      return validate(p);
    case "segment":
      return segment(p);
    case "email":
      return email(p, rest);
    case "whatsapp":
      return whatsapp(p, rest);
    case "calls":
      return calls(p, rest);
    default:
      out("Usage: outreach <validate|segment|email|whatsapp|calls> (see tools/outreach/README.md)");
      return cmd ? 2 : 0;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    },
  );
}
