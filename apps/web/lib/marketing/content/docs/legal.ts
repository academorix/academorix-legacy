/**
 * `legal` documents: terms of service, privacy policy, data processing agreement, cookie policy,
 * how to delete an account (the Play / App Store account-deletion page) and the child safety
 * standards (the Google Play child-safety standards page, ACA-971).
 *
 * Terms, privacy and DPA are version 1.0, effective 1 December 2026, approved by the owner in
 * English and Arabic on 23 November 2026 (ACA-2108). Their text is NOT written here: it comes from
 * `docs/legal/v1.0/*.md` through `tools/scripts/legal-v1.mjs` (`./legal-v1.generated.ts`), so the
 * page shows the approved text exactly. They are indexed, and final in Arabic (`translationFinal`);
 * in every other language they stay a draft (notice, noindex: English prevails).
 *
 * The cookie policy and the delete-account page (2026-09-29) and the child safety standards
 * (2026-11-26) are still DRAFTS FOR COUNSEL REVIEW: they open with the "Pending legal review —
 * English prevails" notice, carry the Draft badge on /legal and stay noindex, until Qossai
 * confirms each one in writing on ACA-2326 and its entry in `LEGAL_CONFIRMED` is set (the review
 * pack: `docs/legal/review-pack-aca-2326.md`). Bracketed
 * `[… — to be provided / confirm]` markers are deliberate placeholders for facts the owner has not
 * supplied yet; search for "[" before publishing a final version.
 *
 * Shape: hero → one prose section with a contents list. A v1.0 document opens with its version
 * line and the "English prevails" line, then the boxed "The short version"; a draft opens with the
 * boxed review notice and "The short version". Every numbered clause after them carries an
 * anchor, so the contents list links to it.
 */
import { RETENTION_WINDOWS } from "@academorix/domain";

import type { LegalDoc, ProseBlock } from "../schema";

import { LEGAL_V1, type LegalV1Doc } from "./legal-v1.generated";

const UPDATED = "2026-09-29";
/** The day the owner approved v1.0 (the sitemap's `lastmod`; the effective date is in the text). */
const UPDATED_V1 = "2026-11-23";

/**
 * Days between a deletion request and the erasure: the registry default of the platform setting
 * `retention.account.deletionGraceDays` (an operator may only lengthen it). The Arabic and Russian
 * texts are keyed by this English sentence, so a changed default fails their coverage test until
 * the text is reviewed and translated again.
 */
const ACCOUNT_GRACE_DAYS = RETENTION_WINDOWS["retention.account.deletionGraceDays"].default;

/** Owner decisions (2026-09-29) and the placeholders still open (listed in the drafting report). */
const CONTACT_EMAIL = "legal@academorix.com";
const EFFECTIVE = "[effective date — to be set on approval]";

const ENTITY =
  "Academorix is a brand of Figentra Technologies LLC, a limited liability company in the United Arab Emirates.";

const ADDRESS = "Figentra Technologies LLC, United Arab Emirates.";

/**
 * The designated child-safety point of contact Google Play asks for (child safety standards,
 * ACA-971): the legal mailbox until the owner names a dedicated one. Change it here only; the
 * Arabic and Russian dictionaries repeat every sentence that names it.
 */
const CHILD_SAFETY_EMAIL = CONTACT_EMAIL;

/** The documents still drafted here, outside v1.0. */
export type DraftLegalSlug = "cookies" | "delete-account" | "child-safety";

/** A draft document's written legal confirmation (ACA-2326). */
export interface LegalConfirmation {
  /** The day Qossai confirmed the document in writing on ACA-2326 (ISO date; the sitemap's `lastmod`). */
  on: string;
  /** The locales whose translation he confirmed too; `[]` confirms the English text only. */
  translations: readonly string[];
}

/**
 * The base locale a confirmed document lists first in `translationFinal`: an empty list reads as a
 * draft (ACA-2158), so a document confirmed in English only still names a final language.
 */
const CONFIRMED_BASE_LOCALE = "en";

/**
 * Which draft documents have their written legal confirmation (ACA-2326). `null`: still a draft
 * (review notice, Draft badge on /legal, noindex). Set an entry ONLY after Qossai's written
 * "confirm" for that document on ACA-2326, one document at a time if needed. A confirmed document
 * opens with the "English prevails" line instead of the review notice, loses its Draft badge, is
 * indexed in English, and is final in each locale in `translations` (any other locale shows the
 * English text with "Translation pending. The English version prevails."). When no document is a
 * draft, the /legal intro drops its Draft sentence (`legalHubIntro`).
 */
export const LEGAL_CONFIRMED: Readonly<Record<DraftLegalSlug, LegalConfirmation | null>> = {
  cookies: null,
  "delete-account": null,
  "child-safety": null,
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

/** A document drafted here: its words, before any confirmation. */
interface LegalSource {
  slug: DraftLegalSlug;
  title: string;
  summary: string;
  shortVersion: string[];
  clauses: Clause[];
  /** The draft's date (ISO) and how the notice writes it; default the 2026-09-29 drafts. */
  updated?: { iso: string; label: string };
}

/** The review notice a draft opens with, dated as the draft. */
const reviewNotice = (updatedLabel: string): ProseBlock => ({
  heading: "Pending legal review — English prevails",
  boxed: true,
  paragraphs: [
    `This document is a draft prepared for review by our legal counsel. We publish it so academies and families can see how we intend to work. It may change before it takes effect on ${EFFECTIVE}.`,
    `Until then, any signed order form or agreement between your academy and us governs. If a translation differs from the English version, the English version prevails. Last updated: ${updatedLabel}.`,
  ],
});

function legal(
  opts: LegalSource,
  confirmed: LegalConfirmation | null = LEGAL_CONFIRMED[opts.slug],
): LegalDoc {
  const { slug, title, summary } = opts;
  const updated = opts.updated ?? { iso: UPDATED, label: "29 September 2026" };
  // Confirmed (ACA-2326): the v1.0 "English prevails" line in place of the review notice.
  const opening: ProseBlock = confirmed
    ? { paragraphs: [LEGAL_V1.terms.prevails] }
    : reviewNotice(updated.label);
  return {
    _type: "legal",
    _id: `legal-${slug}`,
    slug,
    title,
    summary,
    updated: confirmed?.on ?? updated.iso,
    seo: confirmed
      ? { title, description: summary }
      : { title, description: summary, noIndex: true },
    ...(confirmed ? { translationFinal: [CONFIRMED_BASE_LOCALE, ...confirmed.translations] } : {}),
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
        tocLabel: "Contents",
        blocks: [
          opening,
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
          "academorix.settings.scope, academorix.athletes.views, academorix.console.structure.map, academorix.console.focus:<page> and academorix.console.filter-rail:<page> (local storage): layout choices and saved views.",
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

/** Facts from `services/platform/identity/account-deletion.ts` and `account-erase-job.ts`; retention from PRIVACY. */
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
 * the in-app report, CSAM removal and reporting, the laws followed and a designated contact. Facts from `services/comms/messaging` (families
 * message staff only, a guardian copied on every staff ↔ under-18 thread, no staff delete, 7-year
 * retention, Report → `safety.raiseConcern`), `services/comms/community` (photo consent at read,
 * contact-seeking held, report), `services/care/safety` (DSL rota, pickup codes). The owner
 * confirms the contact and enters `https://academorix.com/legal/child-safety` in Play Console.
 */
const CHILD_SAFETY_SOURCE: LegalSource = {
  slug: "child-safety",
  title: "Child safety standards",
  summary:
    "Our standards against child sexual abuse and exploitation (CSAE) in the Academorix apps, console and website: what we prohibit, how to report a concern, what we do about it and who to contact.",
  updated: { iso: "2026-11-26", label: "26 November 2026" },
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

const DRAFT_SOURCES: Readonly<Record<DraftLegalSlug, LegalSource>> = {
  cookies: COOKIES_SOURCE,
  "delete-account": DELETE_ACCOUNT_SOURCE,
  "child-safety": CHILD_SAFETY_SOURCE,
};

/**
 * A drafted document as the site builds it: with its `LEGAL_CONFIRMED` entry by default, or with
 * the `confirmed` given (tests, and a preview of a confirmation before it is set).
 */
export const draftLegalDoc = (
  slug: DraftLegalSlug,
  confirmed: LegalConfirmation | null = LEGAL_CONFIRMED[slug],
): LegalDoc => legal(DRAFT_SOURCES[slug], confirmed);

const COOKIES = draftLegalDoc("cookies");
const DELETE_ACCOUNT = draftLegalDoc("delete-account");
const CHILD_SAFETY = draftLegalDoc("child-safety");

/** Exported on its own so the redesign serves it before the dataset has a copy (`docs/land`). */
export { CHILD_SAFETY };

export const LEGAL: LegalDoc[] = [TERMS, PRIVACY, DPA, COOKIES, DELETE_ACCOUNT, CHILD_SAFETY];

/**
 * What a document's card on the /legal hub says (and `/llms.txt`, which reads the cards). The v1.0
 * summaries name the operating company (Figentra Technologies LLC since ACA-2113, 25 Nov 2026); the
 * hub's cards describe the document and name no company, so a later change of entity never reaches
 * them. A draft's own summary names none and is its card.
 */
const CARD_SUMMARY: Partial<Record<string, string>> = {
  terms: "The agreement between Academorix and the academies that use it.",
  privacy: "How personal data — including children's data — is collected, used and protected.",
  dpa: "The data processing terms between Academorix (processor) and your academy (controller).",
};

/** The /legal hub's card text for a legal document. */
export const legalCardSummary = (l: LegalDoc): string => CARD_SUMMARY[l.slug] ?? l.summary;

/**
 * Whether a legal document is still a draft awaiting legal review: not v1.0 and not confirmed on
 * ACA-2326 (neither lists `translationFinal`). An empty list names no final translation and is a
 * draft too (ACA-2158).
 */
export const isDraftLegal = (l: Pick<LegalDoc, "translationFinal">): boolean =>
  !l.translationFinal?.length;

/** The /legal hub card's badge: "Draft" while the document awaits legal review, none after. */
export const legalCardBadge = (l: Pick<LegalDoc, "translationFinal">): { badge?: string } =>
  isDraftLegal(l) ? { badge: "Draft" } : {};

/** The /legal intro while a document is still a draft, and once none is (ACA-2326). */
export const LEGAL_HUB_INTRO = {
  draft:
    "Terms, privacy, data processing and cookies from Figentra Technologies LLC, which operates Academorix. The terms, privacy policy and data processing agreement are version 1.0, effective 1 December 2026; a document marked Draft is still awaiting legal review. If a translation differs from the English version, the English version prevails.",
  final:
    "Terms, privacy, data processing and cookies from Figentra Technologies LLC, which operates Academorix. The terms, privacy policy and data processing agreement are version 1.0, effective 1 December 2026. If a translation differs from the English version, the English version prevails.",
} as const;

/** The /legal hub's intro: it names the Draft badge only while a document still carries one. */
export const legalHubIntro = (
  docs: readonly Pick<LegalDoc, "translationFinal">[] = LEGAL,
): string => (docs.some(isDraftLegal) ? LEGAL_HUB_INTRO.draft : LEGAL_HUB_INTRO.final);
