/*
 * `/llms.txt` (plan ai-full-scope §11): a plain map of the public marketing site for language
 * models, in the llmstxt.org shape — the site's name, one line about it, then sections of links
 * with one-line descriptions. Built from the same public documents as the sitemap (indexable
 * pages, sports, solutions and resources; legal documents as links), never from the app, the
 * console, sign-in or any academy. Pure: the route (app/llms.txt/route.ts) passes the documents;
 * scripts/llms-txt.test.mjs keeps it in step with the sitemap.
 */

export interface LlmsDoc {
  title: string;
  path: string;
  description: string | null;
}

export interface LlmsSection {
  title: string;
  docs: readonly LlmsDoc[];
}

/** Paths that must never be listed (the app, sign-in, internal routes). */
export const LLMS_EXCLUDED = /^\/(app|auth|api|console|dashboard|pay|join|share|draft-mode)(\/|$)/;

const oneLine = (s: string | null | undefined) =>
  (s ?? "").replace(/\s+/g, " ").replace(/[[\]]/g, "").trim();

export function llmsTxt(o: {
  siteName: string;
  siteUrl: string;
  summary: string;
  sections: readonly LlmsSection[];
}): string {
  const base = o.siteUrl.replace(/\/$/, "");
  const lines = [`# ${o.siteName}`, "", `> ${oneLine(o.summary)}`, ""];
  for (const s of o.sections) {
    const docs = s.docs.filter((d) => !LLMS_EXCLUDED.test(d.path));
    if (!docs.length) continue;
    lines.push(`## ${s.title}`, "");
    for (const d of [...docs].sort((a, b) => a.path.localeCompare(b.path))) {
      const desc = oneLine(d.description);
      lines.push(
        `- [${oneLine(d.title)}](${base}${d.path === "/" ? "" : d.path})${desc ? `: ${desc}` : ""}`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** The one-line summary at the top. */
export const LLMS_SUMMARY =
  "Academorix is software for sports academies: scheduling and RSVPs, attendance, development and progress cards, payments, safeguarding and family apps, with Academorix AI drafts that a person reviews. This file lists the public website's pages.";
