/**
 * `/llms.txt` (GEO audit L11): a plain Markdown summary of the site for AI assistants, in the
 * llmstxt.org shape (an H1, a quoted summary, then H2 sections of links). Dependency-free.
 *
 * Every sentence is content the site already renders (`getSiteFacts` reads it through the
 * content loader). This file only arranges it: no claim, number or name is written here.
 */

export interface FactLink {
  title: string;
  /** One line about the page, when the content has one. */
  summary?: string;
  /** Absolute URL. */
  url: string;
}

export interface FactPlan {
  name: string;
  forWho: string;
  /** The plan's limits line ("200 athletes · 2 branches · …"). */
  limits: string;
  /** Formatted monthly prices, one per currency ("AED 249"). */
  prices: string[];
  /** True when the prices are "from" prices (a plan priced with the academy). */
  from: boolean;
}

export interface SiteFacts {
  name: string;
  url: string;
  /** One line: what it is. */
  tagline: string;
  /** Two or three lines: what it does and for whom. */
  summary: string;
  description: string;
  /** The home page's "at a glance" figures. */
  glance: { value: string; label: string }[];
  audiences: FactLink[];
  featuresSummary: string;
  featureAreas: FactLink[];
  sports: FactLink[];
  plans: FactPlan[];
  /** The free-trial line of the pricing page. */
  trial?: string;
  /** Short assurances and tax notes shown with the prices. */
  pricingNotes: string[];
  pricingUrl: string;
  /** The regions the pricing page is priced for, with their currency. */
  regions: { region: string; currency: string }[];
  /** The languages of this website, each in its own script. */
  languages: string[];
  /** The registered company (the footer's legal notice). */
  company: string;
  contactEmail: string;
  pages: FactLink[];
  resources: FactLink[];
  legal: FactLink[];
}

/** The few connecting words around the facts (`FACTS_LABELS` in `./facts-labels`). */
export interface FactsLabels {
  title: string;
  lede: string;
  seoDescription: string;
  what: string;
  glance: string;
  who: string;
  features: string;
  sports: string;
  pricing: string;
  /** How the prices read: per month, billed monthly. */
  pricesNote: string;
  /** `{prices}` for a plan priced with the academy. */
  from: string;
  countries: string;
  countriesLede: string;
  languages: string;
  languagesLede: string;
  company: string;
  contact: string;
  pages: string;
  resources: string;
  legal: string;
  /** Link text to the pricing page. */
  seePricing: string;
}

/** One line of text: collapsed whitespace, so a content line break never breaks the Markdown. */
const line = (s: string | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();

const link = (l: FactLink): string => {
  const summary = line(l.summary);
  return `- [${line(l.title)}](${l.url})${summary ? `: ${summary}` : ""}`;
};

const section = (title: string, lines: string[]): string[] =>
  lines.length ? [`## ${title}`, "", ...lines, ""] : [];

/** A plan as one sentence: name, who it is for, limits, prices. */
export function planLine(p: FactPlan, labels: Pick<FactsLabels, "from">): string {
  const prices = p.prices.join(", ");
  const priced = p.from ? labels.from.replace("{prices}", prices) : prices;
  return [`**${line(p.name)}**`, line(p.forWho), line(p.limits), prices ? priced : ""]
    .filter(Boolean)
    .join(" — ");
}

/** The `/llms.txt` body. */
export function llmsTxt(f: SiteFacts, labels: FactsLabels): string {
  return [
    `# ${f.name}`,
    "",
    `> ${line(f.tagline)} ${line(f.summary)}`,
    "",
    line(f.description),
    "",
    ...section(
      labels.glance,
      f.glance.map((g) => `- ${line(g.value)} ${line(g.label)}`),
    ),
    ...section(labels.who, f.audiences.map(link)),
    ...section(labels.features, [
      ...(f.featuresSummary ? [line(f.featuresSummary), ""] : []),
      ...f.featureAreas.map(link),
    ]),
    ...section(labels.sports, f.sports.map(link)),
    ...section(labels.pricing, [
      labels.pricesNote,
      "",
      ...f.plans.map((p) => `- ${planLine(p, labels)}`),
      ...(f.trial ? [`- ${line(f.trial)}`] : []),
      ...f.pricingNotes.map((n) => `- ${line(n)}`),
      `- [${labels.seePricing}](${f.pricingUrl})`,
    ]),
    ...section(labels.countries, [
      labels.countriesLede,
      "",
      ...f.regions.map((r) => `- ${line(r.region)} (${r.currency})`),
    ]),
    ...section(labels.languages, [`${labels.languagesLede} ${f.languages.join(", ")}.`]),
    ...section(labels.company, [line(f.company)]),
    ...section(labels.pages, f.pages.map(link)),
    ...section(labels.resources, f.resources.map(link)),
    ...section(labels.legal, f.legal.map(link)),
    ...section(labels.contact, [`- ${f.contactEmail}`, `- ${f.url}/contact`]),
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd()
    .concat("\n");
}
