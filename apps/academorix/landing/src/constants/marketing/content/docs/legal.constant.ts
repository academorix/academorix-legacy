/**
 * `legal` documents: terms of service, privacy policy, data processing agreement, cookie policy,
 * how to delete an account (the Play / App Store account-deletion page) and the child safety
 * standards (the Google Play child-safety standards page, ACA-971).
 *
 * Terms, privacy and DPA are version 1.0.2: version 1.0, effective 1 December 2026, approved by the
 * owner in English and Arabic on 23 November 2026 (ACA-2108), with the company's registered name
 * corrected (28 Nov 2026, ACA-2547) and the Terms' trial clause and "pilot agreement" naming added
 * (29 Nov 2026, ACA-2753), both non-material. The Terms print "Version 1.0.2" with no effective date
 * (a version is in effect from the release that carries it); privacy and the DPA keep their version
 * line. Their text is NOT written here: it comes from
 * `apps/academorix/docs/src/internal/policies/legal/v1.0.5/*.md` through `packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs` (`./legal-v1.generated.ts`), so the
 * page shows the approved text exactly. They are indexed, and final in Arabic (`translationFinal`);
 * in every other language they show the English text with the translation-pending notice
 * (noindex: English prevails).
 *
 * The cookie policy and the delete-account page (2026-09-29) and the child safety standards
 * (2026-11-26) were approved by the owner on 2026-11-27 (FIG-88, ACA-2326): each opens with the
 * "English prevails" line, is indexed, carries no Draft badge and is final in the languages listed
 * in its `LEGAL_CONFIRMED` entry. Bracketed `[… — to be provided / confirm]` markers are
 * deliberate placeholders for facts the owner has not supplied yet; search for "[" before
 * publishing a final version.
 *
 * Shape: hero → one prose section with a contents list. A v1.0 document opens with its version
 * line and the "English prevails" line, then the boxed "The short version"; the other documents
 * open with the "English prevails" line and "The short version". Every numbered clause after them
 * carries an anchor, so the contents list links to it.
 *
 * Version 2.2 (Legal & Compliance Framework v2.2; legal and technical team approvals confirmed by
 * management on 27 November 2026) is built here too but NOT served: `LEGAL` follows the server-side
 * setting `legal.version` (`../legal-version.constant.ts`), "1.0" by default on every environment. Its nine
 * public texts come from `apps/academorix/docs/src/internal/policies/legal/v2.2.1/*.en.md` (v2.2 as corrected, ACA-3058) through `packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs`
 * (`./legal-v22.generated.ts`), at the routes of the record's Version Control Register: eight
 * `legal` documents (/legal/terms, /legal/end-user-terms, /legal/privacy, /legal/dpa,
 * /legal/cookies, /legal/delete-account, /legal/child-safety, /legal/responsible-ai) and the Trust
 * Center at /trust (`legalTrustPage`). Each opens with its version line: "Version 2.2 · Not yet in
 * effect" while `legal.effectiveDate` is unset (the owner names it later). The record holds no
 * translation, so v2.2 is final in English only: every other language shows the English text with
 * "Translation pending. The English version prevails." and stays out of the index.
 */
import { RETENTION_WINDOWS } from "@academorix/domain";
import { COMPANY_FACTS, LEGAL_CONTACT_EMAIL } from "@academorix/domain/company-facts";

import { LEGAL_SETTINGS, longDate, type LegalSettings } from "../legal-version.constant";
import type { AccountDeletionRequestSection, LegalDoc, PageDoc, ProseBlock } from "../schema";

import { LEGAL_V1, type LegalV1Doc } from "./legal-v1.generated";
import {
  LEGAL_V22,
  LEGAL_V22_VERSION,
  type LegalV22Block,
  type LegalV22Doc,
  type LegalV22Slug,
} from "./legal-v22.generated";

/** The day the owner approved v1.0 (the sitemap's `lastmod`; the effective date is in the text). */
const UPDATED_V1 = "2026-11-23";

/**
 * Days between a deletion request and the erasure the page states: the registry default of the
 * platform setting `retention.account.deletionGraceDays` (the promise; identity erases two days
 * before it, `account-erase-job.ts`). The Arabic and Russian texts are keyed by this English
 * sentence, so a changed default fails their coverage test until the text is reviewed and
 * translated again.
 */
const ACCOUNT_GRACE_DAYS = RETENTION_WINDOWS["retention.account.deletionGraceDays"].default;

/**
 * The company's name and the legal contact come from one place, `@academorix/domain`
 * `company-facts.ts` (`COMPANY_FACTS.legalName`, `LEGAL_CONTACT_EMAIL`; ACA-2113), never a literal
 * here: a change of entity or mailbox is made there once and reaches every legal text. The
 * sentences below are unchanged as written, so the Arabic and Russian dictionaries keyed by them
 * still match (and stop matching, failing their coverage tests, when the company changes).
 */
const COMPANY = COMPANY_FACTS.legalName;
const CONTACT_EMAIL = LEGAL_CONTACT_EMAIL;

/** How long the website's deletion link works (identity `WEB_DELETION_LINK_MINUTES`). */
const DELETION_LINK_MINUTES = 60;

const ENTITY = `Academorix is a brand of ${COMPANY}, a limited liability company in the United Arab Emirates.`;

const ADDRESS = `${COMPANY}, United Arab Emirates.`;

/**
 * The designated child-safety point of contact Google Play asks for (child safety standards,
 * ACA-971): the legal mailbox until the owner names a dedicated one. Change it here only; the
 * Arabic and Russian dictionaries repeat every sentence that names it.
 */
const CHILD_SAFETY_EMAIL = CONTACT_EMAIL;

/** The documents written here, outside v1.0. */
export type WrittenLegalSlug = "cookies" | "delete-account" | "child-safety";

/** A document's approval record (ACA-2326). */
export interface LegalConfirmation {
  /** The day the document was approved (ISO date; the sitemap's `lastmod`). */
  on: string;
  /** The locales whose translation was approved too; `[]` approves the English text only. */
  translations: readonly string[];
}

/**
 * The base locale an approved document lists first in `translationFinal`: an empty list would
 * read as a draft (ACA-2158), so a document approved in English only still names a final language.
 */
const CONFIRMED_BASE_LOCALE = "en";

/**
 * The approval of each document written here: the owner approved the legal documents on 27
 * November 2026 (FIG-88, ACA-2326). The English text and its Arabic translation are final; any
 * other locale shows the English text with "Translation pending. The English version prevails."
 */
export const LEGAL_CONFIRMED: Readonly<Record<WrittenLegalSlug, LegalConfirmation>> = {
  cookies: { on: "2026-11-27", translations: ["ar"] },
  "delete-account": { on: "2026-11-27", translations: ["ar"] },
  "child-safety": { on: "2026-11-27", translations: ["ar"] },
};

/** A paragraph, or a bullet list that belongs to the paragraph before it. */
type Part = string | string[];

interface Clause {
  anchor: string;
  heading: string;
  body: Part[];
}

/** One clause → prose blocks: a new block starts whenever a paragraph follows a bullet list. */
function clauseBlocks(n: number, c: Clause): ProseBlock[] {
  const blocks: ProseBlock[] = [];
  let current: ProseBlock = { heading: `${n}. ${c.heading}`, anchor: c.anchor, paragraphs: [] };
  for (const part of c.body) {
    if (typeof part === "string") {
      if (current.bullets) {
        blocks.push(current);
        current = { paragraphs: [] };
      }
      current.paragraphs.push(part);
    } else {
      if (current.bullets || current.paragraphs.length === 0) {
        throw new Error(`legal: a bullet list in "${c.heading}" needs a lead-in paragraph`);
      }
      current.bullets = part;
    }
  }
  blocks.push(current);
  return blocks;
}

/** A document written here: its words. */
interface LegalSource {
  slug: WrittenLegalSlug;
  title: string;
  summary: string;
  shortVersion: string[];
  clauses: Clause[];
  /** The delete-account page's web request form, between the hero and the text (ACA-2557). */
  request?: Omit<AccountDeletionRequestSection, "_type" | "_key">;
}

function legal(opts: LegalSource, confirmed: LegalConfirmation): LegalDoc {
  const { slug, title, summary } = opts;
  return {
    _type: "legal",
    _id: `legal-${slug}`,
    slug,
    title,
    summary,
    updated: confirmed.on,
    seo: { title, description: summary },
    translationFinal: [CONFIRMED_BASE_LOCALE, ...confirmed.translations],
    sections: [
      {
        _type: "hero",
        _key: "hero",
        eyebrow: "Legal",
        title,
        body: summary,
        tone: "default",
        visual: "none",
      },
      ...(opts.request
        ? [{ _type: "accountDeletionRequest" as const, _key: "request", ...opts.request }]
        : []),
      {
        _type: "prose",
        _key: "body",
        tocLabel: "Contents",
        blocks: [
          { paragraphs: [LEGAL_V1.terms.prevails] },
          {
            heading: "The short version",
            anchor: "short-version",
            boxed: true,
            paragraphs: [
              "A plain summary to help you read the rest. It is not a substitute for the full text.",
            ],
            bullets: opts.shortVersion,
          },
          ...opts.clauses.flatMap((c, i) => clauseBlocks(i + 1, c)),
        ],
      },
    ],
  };
}

/** A v1.0 document (`./legal-v1.generated.ts`): indexed, final in Arabic, no review notice. */
function legalV1(slug: keyof typeof LEGAL_V1, src: LegalV1Doc = LEGAL_V1[slug]): LegalDoc {
  const { title, summary } = src;
  return {
    _type: "legal",
    _id: `legal-${slug}`,
    slug,
    title,
    summary,
    updated: UPDATED_V1,
    seo: { title, description: summary },
    translationFinal: ["ar"],
    sections: [
      {
        _type: "hero",
        _key: "hero",
        eyebrow: "Legal",
        title,
        body: summary,
        tone: "default",
        visual: "none",
      },
      {
        _type: "prose",
        _key: "body",
        tocLabel: src.contentsLabel,
        blocks: [
          { paragraphs: [src.version, src.prevails] },
          {
            heading: src.shortVersion.heading,
            anchor: "short-version",
            boxed: true,
            paragraphs: [src.shortVersion.intro],
            bullets: src.shortVersion.bullets,
          },
          ...src.clauses.flatMap((c) =>
            c.blocks.map((b, i): ProseBlock => ({
              ...(i === 0 ? { heading: c.heading, anchor: c.anchor } : {}),
              paragraphs: b.paragraphs,
              ...(b.bullets ? { bullets: b.bullets } : {}),
            })),
          ),
        ],
      },
    ],
  };
}

/* ----------------------------------------------------------- terms, privacy, DPA */

const TERMS = legalV1("terms");
const PRIVACY = legalV1("privacy");
const DPA = legalV1("dpa");

/* --------------------------------------------------------------- cookies */

const COOKIES_SOURCE: LegalSource = {
  slug: "cookies",
  title: "Cookie policy",
  summary:
    "Which cookies and similar storage the Academorix website and console use, why, and how to change your choices.",
  shortVersion: [
    "We use a few strictly necessary cookies and similar storage to run the website and the console and to remember your choices.",
    "Analytics (Google Analytics 4 on the website, PostHog on the website and console) load only after you say yes.",
    "The website never records session replay. The console records masked replay only with a separate yes, and never on medical or safeguarding screens.",
    "We use no advertising cookies. Change your choice at any time with “Privacy choices” in the footer.",
  ],
  clauses: [
    {
      anchor: "scope",
      heading: "What this policy covers",
      body: [
        `This policy covers academorix.com and the Academorix console, the web app academies sign in to. ${ENTITY}`,
        "Cookies are small files a website stores in your browser. Local storage and session storage are similar browser features that keep data on your device; session storage is cleared when you close the tab. This policy calls all of them “cookies”.",
      ],
    },
    {
      anchor: "categories",
      heading: "Categories and your choices",
      body: [
        "We group cookies into three categories, and you choose for each one:",
        [
          "Necessary: always on. They make the site and console work and remember the choices you make.",
          "Analytics: off until you say yes. Product and website events go to an analytics provider.",
          "Replay: off until you say yes, and only available when analytics is on. Masked recordings of how the console is used.",
        ],
        "Your choice is stored on your device. If we change what we use in a way that needs your consent again, we will ask again.",
      ],
    },
    {
      anchor: "necessary",
      heading: "Necessary cookies",
      body: [
        "On the website:",
        [
          "academorix.landing.consent (local storage): remembers your cookie choices, until you change them or clear your browser storage.",
          "theme (local storage): remembers light or dark mode.",
          "amx-currency (cookie): remembers the currency you chose for prices. Expires after one year.",
        ],
        "In the console:",
        [
          "better-auth.session_token (cookie; “__Secure-” is added to the name on secure connections): keeps you signed in. HttpOnly, so page scripts cannot read it. Lasts up to 30 days and is renewed while you use the console.",
          "better-auth.two_factor and better-auth.better-auth-passkey (cookies; “__Secure-” is added to the name on secure connections): set during two-factor or passkey sign-in and removed when the step completes, or after at most 10 minutes. HttpOnly.",
          "better-auth.trust_device (cookie): set only if you choose to trust this device after a two-factor sign-in, so you are not asked for a code on it again. HttpOnly. Expires after 30 days.",
          "academorix.console.consent (local storage): remembers your cookie choices.",
          "academorix.console.theme, academorix.console.locale and academorix.console.digits (local storage): your theme, language and number style.",
          "academorix.console.lastActive and academorix.scope.<workspace> (local storage): the last academy workspace and branch or team you opened.",
          "academorix.settings.scope, academorix.athletes.views, academorix.console.structure.map and academorix.console.filter-rail:<page> (local storage): layout choices and saved views.",
          "academorix.draft.<form> (local storage): unsaved form drafts, removed when you save or discard them.",
          "academorix.console.lastRoute and academorix.console.assistant.thread (session storage): the last settings page and the assistant conversation in the current tab.",
          "academorix.console.token (local storage): used only in demonstration environments to keep a sample session.",
        ],
      ],
    },
    {
      anchor: "analytics",
      heading: "Analytics cookies (only with your consent)",
      body: [
        "None of these are set, and the providers' scripts are not loaded, until you say yes:",
        [
          "Google Analytics 4, on the website only: the _ga and _ga_<container-id> cookies, which Google sets to expire after up to two years. Advertising storage, ad personalisation and Google signals are switched off.",
          "PostHog, on the website and console: a ph_<project>_posthog cookie and local storage entry, which expires after one year. Automatic capture is off; only a catalogue of named events is sent, with opaque ids and no children's personal data. PostHog hosts this data in the EU.",
        ],
      ],
    },
    {
      anchor: "replay",
      heading: "Session replay (only with your consent)",
      body: [
        "The website never records session replay. In the console, if you allow replay, PostHog records how pages are used, with every input and all text masked and images and video blocked. Replay stops before a medical, safeguarding, incident or return-to-play screen is shown.",
      ],
    },
    {
      anchor: "advertising",
      heading: "No advertising cookies",
      body: [
        "We do not use advertising or cross-site tracking cookies, and we do not sell or share data for advertising.",
      ],
    },
    {
      anchor: "mobile",
      heading: "Mobile apps",
      body: [
        "The coach, family and athlete apps keep your sign-in in the device's secure storage and remember your preferences on the device. They send analytics only if you consent in the app.",
      ],
    },
    {
      anchor: "choices",
      heading: "Changing your choices",
      body: [
        "Use “Privacy choices” in the website footer, or the privacy settings in the console, to change your choices at any time. Withdrawing consent stops the analytics and replay cookies from being used from then on.",
        "You can also delete cookies and site data in your browser settings. If you block necessary cookies, parts of the site or console may not work.",
      ],
    },
    {
      anchor: "changes-contact",
      heading: "Changes and contact",
      body: [
        "We will update this policy when the cookies we use change, and show the date of the latest version at the top.",
        `Questions: ${CONTACT_EMAIL}. ${ADDRESS}`,
      ],
    },
  ],
};

/* -------------------------------------------------------- delete account */

/**
 * Facts from `services/id/identity/src/modules/account/actions/account-deletion.action.ts`, `account-deletion-web.ts` (the form and
 * its emailed link, ACA-2557) and `account-erase-job.ts`; retention from PRIVACY.
 */
const DELETE_ACCOUNT_SOURCE: LegalSource = {
  slug: "delete-account",
  title: "Delete your account",
  summary:
    "How to delete your Academorix account, in the app or by email, what we delete and what is kept.",
  shortVersion: [
    "In the app: Me → Settings → Delete account.",
    `Without the app: write to ${CONTACT_EMAIL} from the email address on your account.`,
    `Sign-in stops at once. We erase your account data ${ACCOUNT_GRACE_DAYS} days later.`,
    "Records an academy keeps, such as invoices, attendance and safeguarding records, stay with the academy.",
  ],
  request: {
    anchor: "request",
    eyebrow: "On the web",
    title: "Delete your account without the app",
    body: "Enter the email address of your Academorix account. We email a link to that address; open it and confirm to delete the account.",
    emailLabel: "Email address",
    emailPlaceholder: "name@example.com",
    submit: "Email me the link",
    note: `The link works for ${DELETION_LINK_MINUTES} minutes and only once. Nothing is deleted until you confirm.`,
    sentTitle: "Check your email",
    sentBody: `If an Academorix account uses {email}, we have sent it a link to confirm the deletion. It works for ${DELETION_LINK_MINUTES} minutes. If nothing arrives, check your spam folder or write to ${CONTACT_EMAIL}.`,
    again: "Use another address",
    invalidEmail: "Enter a valid email address",
    limited: "Too many requests. Try again in {seconds} seconds.",
    failed: "We couldn't send the link. Check your connection and try again.",
  },
  clauses: [
    {
      anchor: "in-the-app",
      heading: "Delete your account in the app",
      body: [
        "Sign in to the Academorix app, then:",
        [
          "open Me, then Settings;",
          "tap Delete account;",
          "type DELETE to confirm, then tap Delete account.",
        ],
        "You are signed out on every device straight away and can no longer sign in. Asking again changes nothing.",
      ],
    },
    {
      anchor: "without-the-app",
      heading: "Ask us without the app",
      body: [
        `If you can't use the app, write to ${CONTACT_EMAIL} from the email address on your account and ask us to delete it. We may ask you to confirm your identity. We then delete the account in the same way as the app does.`,
      ],
    },
    {
      anchor: "what-is-deleted",
      heading: "What we delete",
      body: [
        `When you ask, we end all your sessions and refuse new sign-ins. ${ACCOUNT_GRACE_DAYS} days later we erase your account data:`,
        [
          "your name is replaced with “Deleted user” and your email address with an address that cannot receive mail;",
          "your profile photo is removed;",
          "your password, social sign-in links, passkeys and two-step verification are deleted.",
        ],
      ],
    },
    {
      anchor: "what-is-kept",
      heading: "What is kept, and for how long",
      body: [
        "Some records are not part of your account and are kept after it is deleted, linked only to “Deleted user”:",
        [
          "records an academy keeps about you or your child, such as attendance, payments, messages, and medical and safeguarding records: the academy controls these and they are kept as the academy instructs. Ask the academy about them;",
          "invoices, billing and tax records: for as long as tax and accounting laws require, currently up to seven years in the UAE;",
          "security logs: up to 12 months. Audit-log entries: for the retention period set for each kind of record;",
          "consent records: for as long as we need to show the consent was given.",
        ],
        "Backups are overwritten on their normal cycle and are protected until then. Our privacy policy explains these periods in full.",
      ],
    },
    {
      anchor: "children",
      heading: "Children's accounts",
      body: [
        "An account an academy manages for a child is deleted by the child's guardian or by the academy. Ask the academy first. If you write to us instead, we will pass your request to the academy and help it respond.",
      ],
    },
    {
      anchor: "contact",
      heading: "Contact",
      body: [`Questions: ${CONTACT_EMAIL}. ${ADDRESS}`],
    },
  ],
};

/* -------------------------------------------------------- child safety */

/**
 * The published standards Google Play's Child Safety Standards policy asks of apps in its Social
 * and Dating categories (ACA-971; Play Console shows the declaration when it applies): CSAE named,
 * the in-app report, CSAM removal and reporting, the laws followed and a designated contact. Facts from `services/academorix/messaging` (families
 * message staff only, a guardian copied on every staff ↔ under-18 thread, no staff delete, 7-year
 * retention, Report → `safety.raiseConcern`), `services/community/community` (photo consent at read,
 * contact-seeking held, report), `services/care/safety` (DSL rota, pickup codes). The owner
 * confirms the contact and enters `https://academorix.com/legal/child-safety` in Play Console.
 */
const CHILD_SAFETY_SOURCE: LegalSource = {
  slug: "child-safety",
  title: "Child safety standards",
  summary:
    "Our standards against child sexual abuse and exploitation (CSAE) in the Academorix apps, console and website: what we prohibit, how to report a concern, what we do about it and who to contact.",
  shortVersion: [
    "We do not tolerate child sexual abuse and exploitation (CSAE) or child sexual abuse material (CSAM) anywhere in Academorix.",
    "In the app, press and hold a message and choose “Report to the safeguarding lead”.",
    `Without the app, or if your concern is about an academy or its staff, write to ${CHILD_SAFETY_EMAIL}.`,
    "We remove CSAM as soon as we know of it, suspend the accounts involved and report it to the authorities.",
    "If a child is in immediate danger, call the police first: 999 in the United Arab Emirates.",
  ],
  clauses: [
    {
      anchor: "scope",
      heading: "What these standards cover",
      body: [
        `These standards apply to the Academorix apps for coaches, families and athletes on Google Play and the App Store, to the Academorix console and to academorix.com. ${ENTITY}`,
        "Sports academies use Academorix to run their programmes, so many of the people it serves are children and their guardians. Keeping those children safe comes before every other feature.",
      ],
    },
    {
      anchor: "prohibited",
      heading: "What we prohibit",
      body: [
        "Child sexual abuse and exploitation is prohibited on Academorix in every form. Nobody may use Academorix to:",
        [
          "create, upload, store, share or ask for child sexual abuse material (CSAM), including drawn, edited or AI-generated images;",
          "groom a child: build a child's or a family's trust in order to abuse or exploit the child;",
          "sexualise a child in words, pictures or video, including comments on a child's photos or clips;",
          "ask a child for private photos or contact details, or to keep a conversation secret or move it off Academorix;",
          "threaten or pressure a child with images or information about them (sextortion);",
          "offer, advertise or arrange a child for sexual purposes, or traffic a child.",
        ],
        "These rules apply to everyone: academy staff and coaches, guardians, athletes and our own team.",
      ],
    },
    {
      anchor: "safeguards",
      heading: "How Academorix protects children",
      body: [
        "Academorix is built so that unsafe contact with a child is hard and is seen:",
        [
          "families message the academy's staff, never each other, and never see other children's details;",
          "when a staff member and an athlete under 18 talk, a guardian is copied on the conversation and cannot be removed from it;",
          "staff cannot delete messages: conversations are kept as safeguarding evidence, for seven years when a child is in them;",
          "each academy names safeguarding leads; only they read safeguarding cases, and every read is logged;",
          "where an academy turns on its community feed, a child's photo is shown only while their guardian's photo consent stands, and posts or comments that seek private contact with a child are held for review;",
          "children are released only to people their guardians approved, checked with a one-time code.",
        ],
      ],
    },
    {
      anchor: "report",
      heading: "How to report a concern",
      body: [
        "In the app, press and hold the message and choose “Report to the safeguarding lead”. In the academy community, use Report on the post or comment. The report reaches the academy's safeguarding lead as a safeguarding concern, and you get a receipt.",
        `Without the app, or if your concern is about an academy, its staff or Academorix itself, write to ${CHILD_SAFETY_EMAIL}. Tell us what happened, when, and who was involved. Never send us an image of a child that may be abuse material: describe it instead.`,
        "If a child is in immediate danger, call the police first: 999 in the United Arab Emirates, or the local emergency number where you are.",
      ],
    },
    {
      anchor: "action",
      heading: "What we do when we learn of abuse",
      body: [
        "When we learn of CSAE or CSAM on Academorix, from a report or in any other way, we:",
        [
          "remove the material, or block access to it, at once;",
          "suspend the accounts involved while we look into it, and close them when the concern is confirmed;",
          "keep the evidence securely, open only to the people who must see it, for as long as the law and any investigation require;",
          "report confirmed CSAM, and any child at risk, to the competent law-enforcement authorities and, where appropriate, to the National Center for Missing & Exploited Children (NCMEC);",
          "tell the academy's safeguarding lead, unless the authorities ask us not to or the concern is about the academy itself;",
          "co-operate fully with the police and the other authorities.",
        ],
        "We never warn the person reported.",
      ],
    },
    {
      anchor: "academies",
      heading: "What we expect of academies",
      body: [
        "Each academy is responsible for safeguarding in its own programmes. Our terms require it to use Academorix lawfully and safely, and we expect it to:",
        [
          "name at least one safeguarding lead in Academorix and keep the list up to date;",
          "check its staff before they work with children, and keep those checks current;",
          "act on every concern raised with it, and report to the authorities as local law requires.",
        ],
        "We may suspend an academy that does not act on a confirmed concern.",
      ],
    },
    {
      anchor: "law",
      heading: "The law we follow",
      body: [
        "We comply with the child-protection laws that apply to us, including UAE Federal Law No. 3 of 2016 on Child Rights (Wadeema's Law) and Federal Decree-Law No. 34 of 2021 on Combating Rumours and Cybercrimes, and with the law of each country where an academy uses Academorix.",
        "We publish these standards as Google Play's Child Safety Standards policy requires.",
      ],
    },
    {
      anchor: "contact",
      heading: "Child-safety contact",
      body: [
        `Our designated child-safety contact handles reports from families, academies, app stores and law enforcement, and can speak to how we prevent CSAM: ${CHILD_SAFETY_EMAIL}. ${ADDRESS}`,
      ],
    },
  ],
};

const WRITTEN_SOURCES: Readonly<Record<WrittenLegalSlug, LegalSource>> = {
  cookies: COOKIES_SOURCE,
  "delete-account": DELETE_ACCOUNT_SOURCE,
  "child-safety": CHILD_SAFETY_SOURCE,
};

/**
 * A document written here as the site builds it: with its `LEGAL_CONFIRMED` entry by default, or
 * with the `confirmed` given (tests).
 */
export const legalDoc = (
  slug: WrittenLegalSlug,
  confirmed: LegalConfirmation = LEGAL_CONFIRMED[slug],
): LegalDoc => legal(WRITTEN_SOURCES[slug], confirmed);

const COOKIES = legalDoc("cookies");
const DELETE_ACCOUNT = legalDoc("delete-account");

/** The v1.0 set: what every environment serves until the owner flips `legal.version`. */
const LEGAL_V1_DOCS: LegalDoc[] = [
  TERMS,
  PRIVACY,
  DPA,
  COOKIES,
  DELETE_ACCOUNT,
  legalDoc("child-safety"),
];

/* ---------------------------------------------------------------- version 2.2 */

/** The day the legal and technical team approvals of v2.2 were confirmed (the sitemap's `lastmod`). */
export const UPDATED_V22 = "2026-11-27";

/** The v2.2 texts served as `legal` documents (/legal/<slug>), in the record's order. */
export const LEGAL_V22_SLUGS = [
  "terms",
  "end-user-terms",
  "privacy",
  "dpa",
  "cookies",
  "delete-account",
  "child-safety",
  "responsible-ai",
] as const satisfies readonly LegalV22Slug[];

/** The settings a v2.2 text names as `{{token}}` (`packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs` `TOKENS`). */
const V22_SETTINGS: Readonly<Record<string, string>> = {
  company: COMPANY,
  legalContact: CONTACT_EMAIL,
};

/** A v2.2 string with its settings filled in; an unknown or broken `{{setting}}` throws. */
export function fillLegalV22(text: string): string {
  const filled = text.replace(/\{\{([^{}]*)\}\}/g, (_, name: string) => {
    const value = V22_SETTINGS[name];
    if (value === undefined) throw new Error(`legal v2.2: unknown setting {{${name}}}`);
    return value;
  });
  if (/\{\{|\}\}/.test(filled)) throw new Error(`legal v2.2: a broken setting in "${text}"`);
  return filled;
}

const fillBlock = (b: LegalV22Block): LegalV22Block => ({
  paragraphs: b.paragraphs.map(fillLegalV22),
  ...(b.bullets ? { bullets: b.bullets.map(fillLegalV22) } : {}),
});

/** A v2.2 text with every `{{setting}}` filled in (company, legal contact). */
const fillDoc = (d: LegalV22Doc): LegalV22Doc => ({
  title: fillLegalV22(d.title),
  summary: fillLegalV22(d.summary),
  contentsLabel: fillLegalV22(d.contentsLabel),
  sections: d.sections.map((s) => ({
    anchor: s.anchor,
    heading: fillLegalV22(s.heading),
    blocks: s.blocks.map(fillBlock),
  })),
});

/**
 * The v2.2 texts as the site serves them: every `{{setting}}` filled (company, legal contact). One
 * entry per slug of the generated module: the `Record` type holds the list complete, so a slug the
 * generator adds or drops fails the typecheck here.
 */
export const LEGAL_V22_TEXTS: Readonly<Record<LegalV22Slug, LegalV22Doc>> = {
  terms: fillDoc(LEGAL_V22.terms),
  "end-user-terms": fillDoc(LEGAL_V22["end-user-terms"]),
  privacy: fillDoc(LEGAL_V22.privacy),
  dpa: fillDoc(LEGAL_V22.dpa),
  cookies: fillDoc(LEGAL_V22.cookies),
  "delete-account": fillDoc(LEGAL_V22["delete-account"]),
  "child-safety": fillDoc(LEGAL_V22["child-safety"]),
  "responsible-ai": fillDoc(LEGAL_V22["responsible-ai"]),
  trust: fillDoc(LEGAL_V22.trust),
};

/** v2.2's version line: its effective date from `legal.effectiveDate`, none while it is unset. */
export function legalV22VersionLine(settings: LegalSettings): string {
  return settings.effectiveDate
    ? `Version ${LEGAL_V22_VERSION} · Effective ${longDate(settings.effectiveDate)}`
    : `Version ${LEGAL_V22_VERSION} · Not yet in effect`;
}

/** The prose of a v2.2 text: the version line, then every section with its anchor. */
function v22Prose(src: LegalV22Doc, settings: LegalSettings) {
  return {
    _type: "prose" as const,
    _key: "body",
    tocLabel: src.contentsLabel,
    blocks: [
      { paragraphs: [legalV22VersionLine(settings)] },
      ...src.sections.flatMap((s) =>
        s.blocks.map((b, i): ProseBlock => ({
          ...(i === 0 ? { heading: s.heading, anchor: s.anchor } : {}),
          paragraphs: b.paragraphs,
          ...(b.bullets ? { bullets: b.bullets } : {}),
        })),
      ),
    ],
  };
}

/** A v2.2 `legal` document: final in English only (the record holds no translation). */
function legalV22(slug: (typeof LEGAL_V22_SLUGS)[number], settings: LegalSettings): LegalDoc {
  const src = LEGAL_V22_TEXTS[slug];
  const { title, summary } = src;
  return {
    _type: "legal",
    _id: `legal-${slug}`,
    slug,
    title,
    summary,
    updated: UPDATED_V22,
    seo: { title, description: summary },
    translationFinal: [CONFIRMED_BASE_LOCALE],
    sections: [
      {
        _type: "hero",
        _key: "hero",
        eyebrow: "Legal",
        title,
        body: summary,
        tone: "default",
        visual: "none",
      },
      v22Prose(src, settings),
    ],
  };
}

/**
 * The v2.2 Trust Center as the /trust page (it replaces the designed trust page, and is pinned to
 * the repository like the legal documents, only while `legal.version` is "2.2"); `null` on v1.0.
 */
export function legalTrustPage(settings: LegalSettings = LEGAL_SETTINGS): PageDoc | null {
  if (settings.version !== "2.2") return null;
  const src = LEGAL_V22_TEXTS.trust;
  return {
    _type: "page",
    _id: "page.trust",
    slug: "trust",
    path: "/trust",
    title: src.title,
    seo: { title: src.title, description: src.summary },
    sections: [
      {
        _type: "hero",
        _key: "hero",
        eyebrow: "Trust",
        title: src.title,
        body: src.summary,
        tone: "default",
        visual: "none",
      },
      v22Prose(src, settings),
    ],
  };
}

/** The `legal` documents the site serves under `settings` (`legal.version`). */
export function legalDocs(settings: LegalSettings = LEGAL_SETTINGS): LegalDoc[] {
  return settings.version === "2.2"
    ? LEGAL_V22_SLUGS.map((slug) => legalV22(slug, settings))
    : LEGAL_V1_DOCS;
}

export const LEGAL: LegalDoc[] = legalDocs();

/**
 * The child safety page the site serves (v1.0's standards, or v2.2's policy at the same route).
 * Exported on its own so the redesign serves it before the dataset has a copy (`docs/land`).
 */
export const CHILD_SAFETY: LegalDoc =
  LEGAL.find((d) => d.slug === "child-safety") ?? legalDoc("child-safety");

/**
 * What a document's card on the /legal hub says (and `/llms.txt`, which reads the cards). The v1.0
 * summaries name the operating company (Figentra Technologies FZ-LLC since ACA-2113, 25 Nov 2026); the
 * hub's cards describe the document and name no company, so a later change of entity never reaches
 * them. The other documents' own summaries name none and are their cards.
 */
const CARD_SUMMARY: Partial<Record<string, string>> = {
  terms: "The agreement between Academorix and the academies that use it.",
  privacy: "How personal data — including children's data — is collected, used and protected.",
  dpa: "The data processing terms between Academorix (processor) and your academy (controller).",
};

/** The /legal hub's card text for a legal document. */
export const legalCardSummary = (l: LegalDoc): string => CARD_SUMMARY[l.slug] ?? l.summary;

/** The /legal intro. */
export const LEGAL_HUB_INTRO = `Terms, privacy, data processing and cookies from ${COMPANY}, which operates Academorix. The terms, privacy policy and data processing agreement are version 1.0, effective 1 December 2026. If a translation differs from the English version, the English version prevails.`;

/** The /legal intro under v2.2: no date (each document's version line says when it takes effect). */
export const LEGAL_HUB_INTRO_V22 = `Terms, privacy, data processing and our other policies from ${COMPANY}, which operates Academorix. They are version 2.2; each document shows when it takes effect. If a translation differs from the English version, the English version prevails.`;

/** The /legal hub's intro, for the version the site serves. */
export const legalHubIntro = (settings: LegalSettings = LEGAL_SETTINGS): string =>
  settings.version === "2.2" ? LEGAL_HUB_INTRO_V22 : LEGAL_HUB_INTRO;
