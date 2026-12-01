#!/usr/bin/env node
/*
 * The end-to-end check of the Book a demo page against staging (ACA-2344, runbook
 * apps/academorix/help/src/internal/runbooks/demo-booking.md). Run by the check session or Build Box, never by a build lane.
 *
 *   node scripts/demo-staging-check.mjs                          read-only: GETs only, nothing is sent
 *   node scripts/demo-staging-check.mjs --send --to <inbox>      one marked test request per language
 *
 * Options:
 *   --base <url>      the landing to check (default https://staging.academorix.com). A production
 *                     host (academorix.com, www.academorix.com) is refused for --send.
 *   --locales en,ar   the page languages to check (default en,ar; at most 2 with --send).
 *   --to <address>    the owner-named test inbox; required with --send. Our own domain only
 *                     (academorix.com or academorix.online), so a real academy is never written to.
 *   --gap <seconds>   pause between two test sends (default 300: the per-network limit is 10 a
 *                     minute and the per-address limit 5 an hour).
 *
 * Read-only mode fetches each `/demo` page and the form endpoint with GET (a POST-only route
 * answers 405, which proves it is deployed without sending anything). With `--send` it posts the
 * page's own request (the JSON `submitDemo` sends, with `x-page-locale`) once per language, marked
 * "TEST ACA-2344 do not contact", and expects `200 { ok: true, ref, delivered: true }`. Everything
 * after that (the team inbox, the acknowledgement in the test inbox, the Worker log lines) is read
 * by a person: the script prints the references and the list. No field value is logged.
 *
 * The pick-a-time hops (slots, booking, change and cancel links) wait for the self-hosted scheduler
 * (services/academorix/comms/marketing, a backend lane); the script reports them as not built yet.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

export const DEFAULT_BASE = "https://staging.academorix.com";
const PRODUCTION_HOSTS = new Set(["academorix.com", "www.academorix.com"]);
const TEST_DOMAINS = ["academorix.com", "academorix.online"];
const REFERENCE = /^[0-9a-f]{8}$/;

/**
 * Words each page must carry once the redesign and the restored form are deployed: the form's
 * heading, the start of the "on the call" title (its marked word sits in its own element) and the
 * questions' title.
 */
export const PAGE_MARKS = {
  en: ["Tell us about your academy", "Thirty minutes, planned", "Before you book"],
  ar: ["حدّثنا عن أكاديميتك", "ثلاثون دقيقة، نخطّطها", "قبل أن تحجز"],
  ru: ["Расскажите о вашей академии", "Тридцать минут, спланированных", "Перед записью"],
};

/** Read the command line. Throws with a sentence a person can act on. */
export function parseArgs(argv) {
  const opts = { base: DEFAULT_BASE, locales: ["en", "ar"], send: false, to: null, gap: 300 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value.`);
      return v;
    };
    if (a === "--send") opts.send = true;
    else if (a === "--base") opts.base = value().replace(/\/+$/, "");
    else if (a === "--locales") opts.locales = value().split(",").filter(Boolean);
    else if (a === "--to") opts.to = value().trim();
    else if (a === "--gap") opts.gap = Number(value());
    else throw new Error(`Unknown option ${a}. See the header of scripts/demo-staging-check.mjs.`);
  }
  for (const l of opts.locales)
    if (!(l in PAGE_MARKS)) throw new Error(`No page words for locale "${l}" (en, ar or ru).`);
  if (!Number.isFinite(opts.gap) || opts.gap < 0) throw new Error("--gap is a number of seconds.");
  return opts;
}

/** Why a send must not happen, or null when it may. Checked before any request is made. */
export function sendRefusal(opts) {
  if (!opts.send) return null;
  let host;
  try {
    host = new URL(opts.base).hostname;
  } catch {
    return `--base ${opts.base} is not a URL.`;
  }
  if (PRODUCTION_HOSTS.has(host))
    return `${host} is production: the test request only goes to staging or a preview.`;
  if (!opts.to) return "--send needs --to <the owner-named test inbox>.";
  const domain = opts.to.split("@")[1]?.toLowerCase();
  if (!/^[^@\s]+@[^@\s]+$/.test(opts.to) || !TEST_DOMAINS.includes(domain ?? ""))
    return `--to must be a test inbox on ${TEST_DOMAINS.join(" or ")}, never an academy's address.`;
  if (opts.locales.length > 2)
    return "At most two languages per run (the per-address limit is 5 an hour).";
  return null;
}

/** The page path of a locale ("/demo", "/ar/demo"). */
export const demoPath = (locale) => (locale === "en" ? "/demo" : `/${locale}/demo`);

/** The request the page sends, marked as a test in every free-text field. */
export function testRequest(to) {
  return {
    name: "TEST ACA-2344 do not contact",
    email: to,
    phone: "",
    academy: "TEST Academy ACA-2344",
    role: "other",
    size: "lt50",
    country: "United Arab Emirates",
    sports: ["football"],
    message: "Automated check of the demo booking. Please ignore.",
    consent: true,
    website: "",
  };
}

/** Read one answer of the form endpoint into a pass or a reason. */
export function readAnswer(status, body) {
  if (status !== 200 || body?.ok !== true)
    return { pass: false, why: `answered ${status} ${body?.error ?? ""}`.trim() };
  if (typeof body.ref !== "string" || !REFERENCE.test(body.ref))
    return { pass: false, why: "200 without an 8-hex reference (the done state would show none)" };
  if (body.delivered !== true)
    return {
      pass: false,
      ref: body.ref,
      why: "kept by the backend, not emailed: Resend failed or ResendApiKey is not set on the Worker; the operator deletes the website_leads row by this reference",
    };
  return { pass: true, ref: body.ref };
}

/** A GET that never throws: no answer reads as status 0, so the run reports it and goes on. */
async function get(url, accept = "text/html") {
  try {
    const res = await fetch(url, { redirect: "manual", headers: { accept } });
    return { status: res.status, text: res.status === 200 ? await res.text() : "" };
  } catch {
    return { status: 0, text: "" };
  }
}

export async function main(argv, log = console.log) {
  const opts = parseArgs(argv);
  const refusal = sendRefusal(opts);
  if (refusal) throw new Error(refusal);
  let failed = 0;
  const line = (ok, what) => {
    if (!ok) failed++;
    log(`${ok ? "pass" : "FAIL"}  ${what}`);
  };

  log(`Demo page check against ${opts.base} (${opts.send ? "SENDS test requests" : "read-only"})`);
  for (const locale of opts.locales) {
    const path = demoPath(locale);
    const page = await get(opts.base + path);
    line(page.status === 200, `GET ${path} answers ${page.status}`);
    for (const words of PAGE_MARKS[locale])
      line(page.text.includes(words), `${path} shows "${words}"`);
  }
  const route = await get(`${opts.base}/api/forms/demo`, "application/json");
  line(
    route.status === 405,
    `GET /api/forms/demo answers ${route.status} (405: deployed, POST only)`,
  );

  const refs = [];
  if (opts.send) {
    for (const [i, locale] of opts.locales.entries()) {
      if (i > 0 && opts.gap > 0) {
        log(`      waiting ${opts.gap} s before the next language (rate limits)`);
        await sleep(opts.gap * 1000);
      }
      let status = 0;
      let body = {};
      try {
        const res = await fetch(`${opts.base}/api/forms/demo`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-page-locale": locale,
            referer: opts.base + demoPath(locale),
          },
          body: JSON.stringify(testRequest(opts.to)),
        });
        status = res.status;
        body = await res.json().catch(() => ({}));
      } catch {
        // No answer: status 0. The request may still have arrived; check the team inbox first.
      }
      const read = readAnswer(status, body);
      if (read.ref) refs.push({ locale, ref: read.ref });
      line(
        read.pass,
        `POST /api/forms/demo (${locale}): ${read.pass ? `sent, reference ${read.ref}` : read.why}`,
      );
    }
  }

  log("skip  pick a time, booked state, change and cancel links: the scheduler is not built yet");
  if (opts.send && refs.length) {
    log("\nNow check by hand (names only, never a value in a ticket or a message):");
    for (const { locale, ref } of refs) {
      log(`  ${ref} (${locale}): team inbox has "Demo request" with ${ref}, once`);
      log(
        `  ${ref} (${locale}): the test inbox has the acknowledgement in ${locale}, quoting ${ref}`,
      );
      log(
        `  ${ref} (${locale}): Worker log has "[forms] demo ${ref}: sent" and the ack line, no field values`,
      );
    }
    log("  Then delete the test emails from the team inbox (runbook: clean-up).");
  } else if (!opts.send) {
    log(
      "\nNothing was sent. Add --send --to <test inbox> to send one marked request per language.",
    );
  }
  return failed;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exit((await main(process.argv.slice(2))) ? 1 : 0);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  }
}
