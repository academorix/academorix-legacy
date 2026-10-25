/**
 * `legal` documents: terms of service, privacy policy, data processing agreement, cookie policy,
 * and how to delete an account (the Play / App Store account-deletion page).
 *
 * DRAFTS FOR COUNSEL REVIEW (2026-09-29). Every page opens with the "Pending legal review —
 * English prevails" notice and stays noindex until the owner confirms a lawyer has approved the
 * text. Bracketed `[… — to be provided / confirm]` markers are deliberate placeholders for facts
 * the owner has not supplied yet; search for "[" before publishing a final version.
 *
 * Shape: hero → one prose section with a contents list. Its first two blocks are boxed (the
 * review notice and "The short version"); every numbered clause after them carries an anchor,
 * so the contents list links to it. Clause numbers are added here, so reordering is safe.
 */
import type { LegalDoc, ProseBlock } from "../schema";

const UPDATED = "2026-09-29";

/** Owner decisions (2026-09-29) and the placeholders still open (listed in the drafting report). */
const CONTACT_EMAIL = "legal@academorix.com";
const REGION = "the European Union (Encore Cloud, Ireland region)";
const EFFECTIVE = "[effective date — to be set on approval]";

const ENTITY =
  "Academorix is a brand of Figentra Technologies FZ-LLC, a free zone limited liability company licensed by the Ras Al Khaimah Economic Zone Authority (RAKEZ) under Services Licence No. 47034892, with its registered address at VUNE3340, Compass Building – Al Hulaila, Al Hulaila Industrial Zone-FZ, Ras Al Khaimah, United Arab Emirates.";

const ADDRESS =
  "Figentra Technologies FZ-LLC, VUNE3340, Compass Building – Al Hulaila, Al Hulaila Industrial Zone-FZ, Ras Al Khaimah, United Arab Emirates.";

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

function legal(opts: {
  slug: string;
  title: string;
  summary: string;
  shortVersion: string[];
  clauses: Clause[];
}): LegalDoc {
  const { slug, title, summary } = opts;
  return {
    _type: "legal",
    _id: `legal-${slug}`,
    slug,
    title,
    summary,
    updated: UPDATED,
    seo: { title, description: summary, noIndex: true },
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
          {
            heading: "Pending legal review — English prevails",
            boxed: true,
            paragraphs: [
              `This document is a draft prepared for review by our legal counsel. We publish it so academies and families can see how we intend to work. It may change before it takes effect on ${EFFECTIVE}.`,
              "Until then, any signed order form or agreement between your academy and us governs. If a translation differs from the English version, the English version prevails. Last updated: 29 September 2026.",
            ],
          },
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

/* ---------------------------------------------------------------- shared */

const SUB_PROCESSORS = [
  "Stripe — payment processing and payouts for academies (Stripe Connect).",
  "Resend — delivery of transactional email.",
  "Sanity — content management for our website. No academy data.",
  "Cloudflare — website hosting, content delivery and protection against attacks.",
  "Encore Cloud — application hosting, deployment and file storage, in its Ireland region (EU).",
  "Neon — the application's databases and their backups, provisioned through Encore Cloud.",
  "PostHog — product analytics and masked session replay, only with consent. Hosted in the EU.",
  "Google Analytics 4 — website analytics on academorix.com only, only with consent. No academy data.",
  "Sentry \u2014 error monitoring for our website and apps, with no personal data; on the website only with consent. Hosted in the EU.",
  "Cloudflare Web Analytics \u2014 website page statistics on academorix.com, only with consent, without cookies.",
  "Expo — delivery of push notifications to the mobile apps.",
  "Footbar — optional wearables integration, only when a guardian consents.",
  "Better Stack — our status page (status.academorix.com).",
  "Amazon Web Services (Amazon Bedrock) — Academorix AI, only when an academy turns it on. Processed in the EU.",
  "Anthropic — Academorix AI, only when an academy chooses it as its AI provider.",
  "Amazon Web Services (Amazon Textract) — reading scanned documents an academy imports. Processed in the EU (Ireland).",
  "Intercom — in-app support chat for academy staff. Hosted in the EU.",
];

const SUB_PROCESSORS_NOTE =
  "This list will be confirmed before general availability. The current list, including where each provider processes data, is published in our Trust Center.";

const CONSENT_PURPOSES = [
  "photos of the athlete;",
  "video of the athlete;",
  "sharing medical information;",
  "sharing data with others, such as a wearables provider;",
  "marketing messages.",
];

/* ----------------------------------------------------------------- terms */

const TERMS = legal({
  slug: "terms",
  title: "Terms of service",
  summary:
    "The agreement between Figentra Technologies FZ-LLC, which operates Academorix, and the academies that use it.",
  shortVersion: [
    "These terms are a contract between your academy and Figentra Technologies FZ-LLC, which operates Academorix.",
    "Your academy owns its data. We process athlete, family and staff data only to run the service for you.",
    "Families and athletes use the apps free of charge. The academy pays for its plan.",
    "A new academy gets a 15-day free trial. If no plan is chosen by then, its account becomes read-only and nothing is deleted.",
    "Families pay your academy through Stripe. Your academy is the merchant and sets its own refund policy.",
    "Plans are billed monthly or yearly in advance. Prices exclude VAT, and monthly plans can be cancelled at the end of any billing month.",
    "Use the service lawfully and safely, especially where children are involved.",
    "The laws of the UAE, as applied in Ras Al Khaimah, govern these terms.",
  ],
  clauses: [
    {
      anchor: "about",
      heading: "About these terms",
      body: [
        `These terms of service (the “Terms”) govern access to and use of Academorix. ${ENTITY} In these Terms, “Figentra”, “we”, “us” and “our” mean Figentra Technologies FZ-LLC.`,
        "The Terms form a contract between us and the organisation that opens an Academorix account or signs an order form with us (the “Academy” or “you”). The person who accepts them confirms that they are authorised to bind the Academy.",
        "In these Terms:",
        [
          "“Service” means the Academorix web console, the coach, family and athlete apps, and the related APIs, integrations and support.",
          "“Authorised Users” means the Academy's staff and anyone else the Academy gives a console or coach account.",
          "“End Users” means guardians, athletes and other people the Academy invites to the family or athlete apps.",
          "“Customer Data” means data that the Academy, its Authorised Users or its End Users put into the Service, including personal data about athletes, guardians and staff.",
          "“Order Form” means an online plan selection, quote or signed order that refers to these Terms.",
        ],
        "The Data Processing Agreement (DPA), the Privacy Policy and any Order Form form part of these Terms. If they conflict, the Order Form prevails, then the DPA for anything about personal data, then these Terms.",
      ],
    },
    {
      anchor: "accounts",
      heading: "Accounts and eligibility",
      body: [
        "The Service is for businesses and organisations that run sports programmes, such as academies, clubs, schools and activity centres. It is not offered to consumers for personal use. The person who opens the Academy's account must be at least 18 years old.",
        "You must give us accurate account and billing details and keep them up to date.",
        "You are responsible for your Authorised Users and for what they do in the Service. Keep sign-in details confidential, require multi-factor sign-in for administrators, and tell us promptly at the address in section 21 if you suspect unauthorised access.",
        "Guardian and athlete accounts are created only by invitation from the Academy. The Academy decides who is invited and what each person can see, within the controls the Service provides.",
      ],
    },
    {
      anchor: "service",
      heading: "The Service and plans",
      body: [
        "We provide the Service under the plan you choose: Starter, Pro, Business or Enterprise. Each plan's features and limits are those described on our pricing page when you order, or in your Order Form.",
        "A new Academy starts with a free trial of 15 days, with the features and limits of the Pro plan (currently 200 athletes, 2 branches and 10 staff logins). The trial is free of charge, needs no payment card and comes without a service level commitment. We remind you by email and in the console on day 10 and day 14 of the trial.",
        "If no plan is chosen by the end of the trial, the Academy's account becomes read-only: Customer Data is kept and can still be viewed and exported, but changes are refused until a plan is chosen. We do not delete Customer Data because a trial has ended.",
        "We improve the Service over time and may change it. We will not materially reduce the core functionality of a paid plan during the paid period you have already bought, and we will give reasonable notice of material changes.",
        "Features marked “beta”, “preview” or “coming soon”, including AI features, are provided as they are, may change or be withdrawn, and are not covered by any service level commitment.",
        "Support is available through the help center. We publish service status at status.academorix.com. We aim for high availability and give advance notice of planned maintenance where we can. A service level agreement applies only if your Order Form includes one.",
      ],
    },
    {
      anchor: "fees",
      heading: "Fees, billing and taxes",
      body: [
        "Plan fees are billed in advance, monthly or yearly, in the currency shown on the pricing page or in your Order Form: AED for academies in the UAE, SAR in Saudi Arabia and USD elsewhere.",
        "Yearly plans are billed once a year at a lower per-month price. Monthly plans can be cancelled at any time, effective at the end of the current billing month. A yearly plan can be cancelled with effect from the end of its term. Fees already paid are not refunded, except where these Terms or the law say otherwise.",
        "On Starter, Pro and Business, each active athlete above your plan's allowance is billed monthly at your plan's extra-athlete rate. An active athlete is one with an active membership in that month.",
        `Prices exclude VAT and other taxes. Figentra Technologies FZ-LLC is not currently registered for VAT. If it registers, VAT will be added to fees where applicable and we will issue tax invoices. If the law requires you to withhold tax from a payment to us, you will pay the extra amount needed for us to receive the full fee, unless your Order Form says otherwise.`,
        "Card and other online payments for plan fees are processed by Stripe. Enterprise plans can be invoiced on an annual contract, payable within 30 days of the invoice date unless the Order Form says otherwise.",
        "If a payment is overdue, we will tell you. If it is still unpaid 14 days after that notice, we may suspend paid features under section 13.",
        "We may change our prices by giving at least 30 days' notice. A new price applies from your next renewal.",
        "If you dispute an invoice in good faith, tell us within 30 days of receiving it and pay the undisputed part on time.",
      ],
    },
    {
      anchor: "payments",
      heading: "Payments from families",
      body: [
        "If the Academy switches on online payments, families pay the Academy's fees through the Service using Stripe Connect.",
        "The Academy is the merchant for these payments. It sets its fees, is responsible for the programmes and services it sells, issues any receipts or tax invoices to families, accounts for its own taxes, and handles families' questions and complaints.",
        "To accept payments, the Academy must accept Stripe's terms for connected accounts and complete Stripe's identity and business checks. Payments are processed and settled by Stripe under Stripe's terms. We are not a bank or a payment service provider.",
        "For each online payment, we charge the Academorix payment fee for your plan: 1.5% on Starter, 1% on Pro, 0.75% on Business, and the rate agreed in the Order Form on Enterprise. The fee is deducted from the payment. Card processing fees charged by Stripe apply on top and are shown before you switch payments on.",
        "Refunds follow the Academy's own refund and cancellation policy, which the Academy must make available to families before they pay. The following platform rules also apply:",
        [
          "a refund is made to the original payment method and cannot exceed the amount paid;",
          "refunds are recorded in the Academy's ledger and cannot be edited or deleted afterwards;",
          "chargebacks, disputes and the fees Stripe charges for them are the Academy's responsibility;",
          "whether the Academorix payment fee is returned when a payment is refunded is [to be confirmed].",
        ],
        "Nothing in these Terms limits the rights families have against the Academy under consumer protection law, including the UAE Federal Law No. 15 of 2020 on Consumer Protection where it applies.",
      ],
    },
    {
      anchor: "acceptable-use",
      heading: "Acceptable use",
      body: [
        "You must not, and must make sure your Authorised Users and End Users do not:",
        [
          "break any law, including laws on child protection, data protection, electronic communications and consumer protection;",
          "upload content that is unlawful, harassing, discriminatory or sexually explicit, or that exploits or endangers a child;",
          "share a child's photo or video without the guardian's consent recorded for that purpose;",
          "send marketing messages to anyone who has not consented to receive them;",
          "try to access another academy's data, or scan, probe or test the Service's security without our written permission;",
          "interfere with or overload the Service, introduce malicious code, or get around its limits or access controls;",
          "scrape, copy, reverse-engineer or resell the Service, except where the law expressly allows it;",
          "use the Service to build a competing product;",
          "rely only on automated processing to make decisions about a child that have legal or similarly significant effects;",
          "record medical or safeguarding information anywhere other than the fields designed for it.",
        ],
        "We may remove content or restrict access that breaches this section, as described in section 13.",
      ],
    },
    {
      anchor: "children",
      heading: "Children, guardians and safeguarding",
      body: [
        "Many athletes are under 18. The Academy is responsible for having a lawful basis to process their data and for obtaining a guardian's consent where the law requires it.",
        "The Service records a guardian's consent separately for each purpose:",
        CONSENT_PURPOSES,
        "The Academy must respect these choices. It must not ask us to process a child's data for a purpose the guardian has declined or withdrawn.",
        "The Service includes safety tools such as safe pickup, ratio checks, access logs, concern reporting and, on Business and Enterprise, safeguarding case management. These tools support the Academy's own safeguarding policies, trained staff and legal duties, including duties to report to the authorities. They do not replace them. We do not monitor Customer Data for safeguarding purposes.",
        "Medical information is kept in a separate, isolated store. The Academy is responsible for its accuracy. The Service is not a medical device and does not give medical advice. In an emergency, call the local emergency services.",
      ],
    },
    {
      anchor: "your-data",
      heading: "Your data",
      body: [
        "The Academy owns its Customer Data. You grant us a limited right to host, copy, process, transmit and display Customer Data only to provide, secure and support the Service, to comply with the law, and as the DPA describes.",
        "For Customer Data, the Academy is the controller and we are the processor, as the DPA sets out. For our own account, billing, security and website data, we are the controller, as our Privacy Policy sets out.",
        "We do not sell Customer Data. We do not use children's data for advertising. We never use medical or safeguarding records for analytics or to train AI models.",
        "We may use service metadata and aggregated statistics that do not identify the Academy or any person to run, secure and improve the Service. These never include medical or safeguarding records.",
        "You can export Customer Data at any time while your subscription is active and for 30 days after it ends.",
        "You are responsible for the lawfulness and accuracy of Customer Data, for the privacy notices you give families and staff, and for obtaining the consents you need.",
      ],
    },
    {
      anchor: "ai",
      heading: "AI features",
      body: [
        "Some features use artificial intelligence (Academorix AI). These principles apply to every one of them:",
        [
          "AI features are optional and stay off until an Academy administrator turns them on;",
          "we do not allow third-party AI providers to train their models on Customer Data, and we do not train general-purpose models on it;",
          "medical and safeguarding records are excluded from AI features;",
          "AI output is a suggestion: a person reviews and approves anything that is sent to families, changes a record or affects an athlete;",
          "an AI feature acts with the permissions of the person using it, never more;",
          "every AI provider we use is listed as a sub-processor.",
        ],
        "AI output can be wrong. You are responsible for reviewing it before you rely on it.",
      ],
    },
    {
      anchor: "ip",
      heading: "Intellectual property and third-party services",
      body: [
        "We and our licensors own the Service, its software and the Academorix brand. Subject to these Terms and payment of the fees, we give the Academy a non-exclusive, non-transferable right to use the Service for its own operations during the subscription.",
        "If you send us feedback or suggestions, we may use them without any obligation to you.",
        "Third-party services you connect, such as Stripe, Footbar or a calendar provider, are governed by their own terms. We are not responsible for them, but we will pass data to them only as you or the relevant guardian instruct.",
      ],
    },
    {
      anchor: "confidentiality",
      heading: "Confidentiality",
      body: [
        "Each party will protect the other's confidential information with at least reasonable care and use it only for the purposes of these Terms. This does not apply to information that is public through no fault of the receiving party, was already known to it, or was developed independently.",
        "A party may disclose confidential information when the law or a competent authority requires it. Where the law allows, it will tell the other party first.",
      ],
    },
    {
      anchor: "security",
      heading: "Security and data location",
      body: [
        "We maintain appropriate technical and organisational security measures, described in the DPA and our Trust Center. We do not currently hold security certifications such as ISO/IEC 27001 or SOC 2. Our Trust Center shows the ones we plan to pursue.",
        `Customer Data is hosted in ${REGION}, as disclosed in our Trust Center. Enterprise customers can discuss other data locations with us.`,
        "We will notify you of a personal data breach affecting Customer Data as the DPA sets out.",
      ],
    },
    {
      anchor: "suspension",
      heading: "Suspension",
      body: [
        "We may suspend all or part of the Service, for the Academy or for particular users, if:",
        [
          "fees are still unpaid 14 days after we notified you that they are overdue;",
          "a breach of section 6 creates a risk to people, to other customers or to the Service;",
          "suspension is needed to deal with a security threat;",
          "the law or a competent authority requires it.",
        ],
        "We will limit a suspension to what is necessary, tell you in advance where we reasonably can, and restore access promptly once the cause is resolved.",
      ],
    },
    {
      anchor: "termination",
      heading: "Term and termination",
      body: [
        "These Terms start when you accept them and continue while you have a subscription. Monthly and yearly subscriptions renew automatically for the same period unless cancelled before the renewal date, in the console or by notice to us.",
        "Either party may end these Terms by notice if the other commits a material breach and does not fix it within 30 days of being told, or immediately if the other becomes insolvent or stops doing business.",
        "We may end a paid plan for our convenience only by giving at least 90 days' notice, and we will refund any prepaid fees for the period after it ends. A trial that ends without a plan does not end these Terms: the account stays read-only, with Customer Data kept, until a plan is chosen or you close the account.",
        "When these Terms end, access to the Service ends and any unpaid fees become due. You can export Customer Data for 30 days. After that, we delete it within 90 days, except for data the law requires us to keep. Copies in backups are deleted as the backups are overwritten on their normal cycle.",
        "Sections that by their nature should survive, including those on fees owed, confidentiality, liability, indemnities and governing law, survive the end of these Terms.",
      ],
    },
    {
      anchor: "warranties",
      heading: "Warranties and disclaimers",
      body: [
        "We will provide the Service with reasonable skill and care, and it will perform materially as described in its documentation. If it does not, tell us and we will fix it. If we cannot fix it within a reasonable time, you may end the affected subscription and we will refund prepaid fees for the unused period.",
        "Each party confirms that it has the authority to enter into these Terms and will comply with the laws that apply to it.",
        "Apart from what these Terms say expressly, and to the extent the law allows, the Service is provided “as is”. We do not promise that it will be uninterrupted or error-free. The Service does not replace professional medical, legal or safeguarding advice.",
      ],
    },
    {
      anchor: "liability",
      heading: "Limitation of liability",
      body: [
        "Nothing in these Terms limits liability that cannot be limited by law, including liability for fraud, wilful misconduct, or death or personal injury caused by negligence.",
        "Neither party is liable for loss of profit, revenue, goodwill or anticipated savings, or for any indirect or consequential loss.",
        "Each party's total liability arising out of or in connection with these Terms in any 12-month period is limited to the fees paid and payable by the Academy for the Service in the 12 months before the event giving rise to the claim. For an Academy in its free trial, or read-only after it, the limit is [USD 100 — for counsel to confirm].",
        "[For counsel to confirm: a higher cap for breaches of the DPA, and whether the payment of fees and the indemnities in section 17 sit outside the cap.]",
      ],
    },
    {
      anchor: "indemnities",
      heading: "Indemnities",
      body: [
        "We will defend the Academy against any third-party claim that the Service infringes that third party's intellectual property rights, and pay the damages and costs finally awarded. If that happens, we may modify the Service, obtain a licence, or end the affected subscription and refund prepaid fees for the unused period. This does not apply to claims caused by Customer Data, third-party services or use of the Service in breach of these Terms.",
        "The Academy will defend us against any third-party claim arising from Customer Data (including a lack of lawful basis or consent to process it), from a breach of section 6 by the Academy or its users, or from the programmes and services the Academy sells to families, and pay the damages and costs finally awarded.",
        "The party claiming protection must tell the other promptly, let it control the defence and settlement, and cooperate reasonably. A settlement that admits fault on behalf of the protected party needs its consent.",
      ],
    },
    {
      anchor: "changes",
      heading: "Changes to these terms",
      body: [
        "We may update these Terms. We will give at least 30 days' notice of a material change, by email or in the console, before it takes effect. A change the law requires may take effect sooner.",
        "If you do not accept a material change, you may end your subscription before the change takes effect, and we will refund prepaid fees for the remaining period. If you continue to use the Service after that date, you accept the updated Terms. Terms negotiated in a signed Order Form are not changed this way.",
      ],
    },
    {
      anchor: "general",
      heading: "General",
      body: [
        "Neither party is liable for delays or failures caused by events beyond its reasonable control.",
        "We may assign these Terms to an affiliate or to a successor of our business by giving notice. The Academy may assign them with our written consent, which we will not unreasonably withhold. We may use subcontractors, and we remain responsible for them.",
        `Notices to the Academy go to its account administrator's email address. Notices to us go to ${CONTACT_EMAIL} and to our registered address.`,
        "These Terms, with the documents in section 1, are the entire agreement between the parties about the Service. If a provision is found unenforceable, the rest stays in force. A failure to enforce a right is not a waiver of it. The parties are independent contractors.",
        "These Terms may be accepted electronically, which has the same effect as a signature under the UAE Federal Decree-Law No. 46 of 2021 on Electronic Transactions and Trust Services.",
        "These Terms are written in English. If a translation differs from the English version, the English version prevails.",
      ],
    },
    {
      anchor: "law",
      heading: "Governing law and disputes",
      body: [
        "These Terms, and any dispute arising out of or in connection with them, are governed by the laws of the United Arab Emirates as applied in the Emirate of Ras Al Khaimah.",
        "The parties will first try to resolve a dispute in good faith by negotiation between senior representatives for 30 days.",
        "If the dispute is not resolved, the courts of the Emirate of Ras Al Khaimah have exclusive jurisdiction. [For counsel to confirm.]",
        "Either party may ask a competent court for urgent interim relief.",
      ],
    },
    {
      anchor: "contact",
      heading: "Contact",
      body: [ADDRESS, `Legal notices and privacy requests: ${CONTACT_EMAIL}.`],
    },
  ],
});

/* --------------------------------------------------------------- privacy */

const PRIVACY = legal({
  slug: "privacy",
  title: "Privacy policy",
  summary:
    "How Figentra Technologies FZ-LLC, which operates Academorix, collects, uses and protects personal data, including children's data.",
  shortVersion: [
    "Figentra Technologies FZ-LLC runs Academorix. For our website and for Academorix accounts, we decide how personal data is used: we are the controller.",
    "For athletes, families and staff inside an academy, the academy decides, and we process that data on its behalf. Ask your academy first.",
    "We collect what running an academy needs. Children's data never goes to analytics or advertising.",
    "Medical and safeguarding records are kept apart, restricted, and never used for analytics or AI.",
    "Analytics and session replay run only if you say yes.",
    `You can access, correct, export or delete your data. Write to ${CONTACT_EMAIL}.`,
  ],
  clauses: [
    {
      anchor: "who-we-are",
      heading: "Who we are and what this policy covers",
      body: [
        `${ENTITY} In this policy, “we”, “us” and “our” mean Figentra Technologies FZ-LLC.`,
        "This policy explains how we handle personal data about visitors to academorix.com, people who contact us or book a demo, the people who hold Academorix accounts, and the athletes, families and staff whose records academies keep in Academorix.",
        "We follow the UAE Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data (the UAE PDPL) and, for academies and users in Saudi Arabia, the Saudi Personal Data Protection Law issued by Royal Decree No. M/19 of 1443H, as amended, and its implementing regulations (the Saudi PDPL), as well as other data protection laws that apply.",
      ],
    },
    {
      anchor: "roles",
      heading: "Our two roles",
      body: [
        "The law gives different duties to the organisation that decides why and how data is used (the controller) and to one that processes data on its behalf (the processor).",
        [
          "We are the controller for website visitors, demo and contact requests, the business contact and billing details of academy customers, the sign-in and security data of every Academorix account, and our own marketing.",
          "We are a processor for the records an academy keeps about its athletes, guardians, families and staff, such as profiles, schedules, attendance, progress, messages, payments, consents, and medical and safeguarding records. The academy is the controller and decides why and how that data is used.",
        ],
        "If you are a guardian, athlete or staff member of an academy, please contact the academy first about your data. If you contact us instead, we will pass your request to the academy and help it respond.",
      ],
    },
    {
      anchor: "data-we-collect",
      heading: "Personal data we collect as controller",
      body: [
        "Depending on how you use our website and services, we collect:",
        [
          "website data: pages viewed, browser and device type, approximate location derived from your IP address, and the referring page;",
          "form data from demo, contact and DPA requests: name, work email, phone number, academy name, country, role, academy size, your message and your marketing preference;",
          "account and sign-in data: name, email, phone number, a hash of your password (we never see the password itself), passkeys, multi-factor settings, sign-in times, IP address and device;",
          "billing data: the academy's legal name, address, VAT number, billing contact, plan and invoices. Card details are collected and held by Stripe, not by us;",
          "support data: your messages, call notes and anything you attach;",
          "usage data: events in our apps, such as which feature was used, sent with opaque ids and only if you consent to analytics, and security logs, which we always keep.",
        ],
      ],
    },
    {
      anchor: "academy-data",
      heading: "Personal data we process for academies",
      body: [
        "On an academy's behalf, and only as it instructs, we process:",
        [
          "athlete data: name, date of birth, gender, photo (with consent), sport, squad, attendance, progress, goals, awards and match data, and wearable data if a guardian connects a device;",
          "guardian and family data: names, relationship to the athlete, contact details, people authorised to collect the athlete, consent choices, payments and messages;",
          "staff data: name, role, contact details, qualifications, background-check status and expiry dates, and schedules;",
          "medical data: allergies, conditions, injuries, return-to-play clearance and emergency information;",
          "safeguarding data: concerns, incidents and cases;",
          "payment data: fees, payment status and ledger records. Card details are held by Stripe.",
        ],
      ],
    },
    {
      anchor: "purposes",
      heading: "How and why we use personal data",
      body: [
        "As controller, we use personal data for these purposes, on these legal bases:",
        [
          "to provide, secure and support the Service: performance of our contract with the academy, and our legitimate interest in running a secure service;",
          "to create and manage accounts, authenticate users and prevent fraud and abuse: performance of a contract, legitimate interests and legal obligations;",
          "to bill academies and keep tax records: performance of a contract and legal obligations;",
          "to answer demo, contact and support requests: steps you ask us to take before a contract, and legitimate interests;",
          "to understand and improve the product through analytics: your consent;",
          "to send marketing email to business contacts: your consent, or a legitimate interest where the law allows it;",
          "to comply with the law and to establish or defend legal claims: legal obligations and legitimate interests.",
        ],
        "Where we rely on consent, you can withdraw it at any time. This does not affect processing that took place before you withdrew it. Under the Saudi PDPL, we do not rely on legitimate interest to process sensitive data.",
        "As processor, we use academy data only to provide the Service on the academy's instructions, as our Terms and DPA set out.",
      ],
    },
    {
      anchor: "children",
      heading: "Children and guardians",
      body: [
        "Many athletes are under 18. We process children's data on behalf of academies, and the academy obtains a guardian's consent where the law requires it.",
        "Academorix records a guardian's consent separately for each purpose:",
        CONSENT_PURPOSES,
        "A guardian can change these choices at any time in the family app or by asking the academy. The Service respects them: for example, a child's photo is not used where photo consent has not been given.",
        "We never sell children's data, use it for advertising or marketing profiles, or send children's names, photos or medical information to analytics tools. Guardians can see which staff opened their child's record.",
        "Our website is not directed at children, and we do not knowingly collect children's data through it.",
        "When a young person can manage their own data depends on local law. The academy decides this with the guardian.",
      ],
    },
    {
      anchor: "special-category",
      heading: "Medical and safeguarding data",
      body: [
        "Medical information is kept in a separate, isolated database that nothing else joins to. Only guardians and authorised medical staff see the full record. A coach sees an athlete's emergency information only around the time of that athlete's session.",
        "Safeguarding records are restricted to the staff the academy designates.",
        "Medical and safeguarding records are never used for analytics, advertising, AI features or aggregated statistics, and session replay never runs on those screens. Every access is written to a tamper-evident audit log.",
      ],
    },
    {
      anchor: "sharing",
      heading: "Who we share data with",
      body: [
        "We do not sell personal data. We share it only with:",
        [
          "the academy, for data we process on its behalf;",
          "our sub-processors, listed below, under written contracts that protect the data;",
          "professional advisers, such as lawyers and auditors, under a duty of confidentiality;",
          "public authorities, when the law requires it;",
          "a buyer or successor of our business, with notice to you.",
        ],
        "Our sub-processors are:",
        SUB_PROCESSORS,
        SUB_PROCESSORS_NOTE,
        "If Academorix later lets a family link a child's record between two academies, it will share only the fields the guardian approves, and never medical or safeguarding records.",
      ],
    },
    {
      anchor: "cookies",
      heading: "Cookies and analytics",
      body: [
        "We use strictly necessary cookies and similar storage to run our website and apps. Analytics (Google Analytics 4 and Cloudflare Web Analytics on the website, PostHog on the website and console), error reports on the website (Sentry) and session replay run only after you say yes, and you can change your choice at any time with “Privacy choices” in the footer. Our cookie policy lists every cookie and storage key.",
      ],
    },
    {
      anchor: "transfers",
      heading: "International transfers",
      body: [
        `Academy data is hosted in ${REGION}, as disclosed in our Trust Center.`,
        "Some sub-processors process limited data in other countries. For example, PostHog processes analytics events in the EU, and Stripe, Cloudflare, Resend and Expo operate international networks.",
        "We transfer personal data out of the UAE or Saudi Arabia only as the UAE PDPL and the Saudi PDPL allow: to a country with an adequate level of protection, with appropriate safeguards such as contractual clauses, or under another exception the law provides. We will tell academies before moving their data to another hosting region.",
      ],
    },
    {
      anchor: "retention",
      heading: "How long we keep data",
      body: [
        "We keep personal data only as long as we need it:",
        [
          "account data: while the account is open, then deleted or anonymised within 90 days of closure, unless we need it for a legal reason;",
          "academy records we process as processor: as the academy instructs. When a subscription ends, the academy can export its data for 30 days, and we delete it within 90 days after that;",
          "billing and tax records: for as long as tax and accounting laws require, currently up to seven years in the UAE;",
          "demo and contact requests: up to 24 months after our last contact, unless you become a customer;",
          "security logs: up to 12 months. Audit-log entries: for the retention period set for each kind of record;",
          "analytics data: [retention period — to be confirmed in each provider's settings];",
          "consent records: while the consent is in effect, and afterwards for as long as we need to show it was given.",
        ],
        "Backups are overwritten on their normal cycle and are protected until then.",
      ],
    },
    {
      anchor: "security",
      heading: "How we protect data",
      body: [
        "Our measures include encryption in transit and at rest, separation of each academy's data in the application and again in the database, least-privilege and time-bound staff access, multi-factor sign-in, audit logging, and automated backups with rehearsed restores.",
        "We do not currently hold ISO/IEC 27001 or SOC 2 certification. Our Trust Center shows the certifications we plan to pursue.",
      ],
    },
    {
      anchor: "breaches",
      heading: "Personal data breaches",
      body: [
        "If a breach affects academy data, we notify the academy without undue delay, as our DPA sets out, and help it meet its own duties.",
        "If a breach affects data we control, we notify the UAE Data Office, the Saudi Data & AI Authority (SDAIA) and the people affected when and as the law requires. Under the Saudi PDPL's implementing regulations, the regulator must be notified within 72 hours of becoming aware of a qualifying breach.",
      ],
    },
    {
      anchor: "rights",
      heading: "Your rights and how to use them",
      body: [
        "Depending on the law that applies to you, you have the right to:",
        [
          "be told how your data is processed;",
          "access your data and receive a copy;",
          "have inaccurate or incomplete data corrected;",
          "have your data erased;",
          "restrict or stop processing, and object to direct marketing;",
          "receive your data in a structured, machine-readable format and have it moved to another provider;",
          "object to decisions made solely by automated processing that significantly affect you;",
          "withdraw consent at any time.",
        ],
        `To use a right, write to ${CONTACT_EMAIL}. For data an academy holds about you or your child, contact the academy first; guardians can also manage consents in the family app. We may ask you to confirm your identity. A guardian may act for their child.`,
        "We respond within 30 days, or within the time the applicable law sets. If we need longer, we will tell you why. Requests are free, unless they are manifestly unfounded or excessive.",
        "You can complain to the UAE Data Office or, in Saudi Arabia, to SDAIA. We would welcome the chance to help first.",
      ],
    },
    {
      anchor: "marketing",
      heading: "Marketing",
      body: [
        "We send marketing email to business contacts only with consent, or where the law otherwise allows it, and every message has an unsubscribe link. We never send marketing to children.",
        "An academy can message families about its own programmes only where a marketing consent is recorded in Academorix.",
      ],
    },
    {
      anchor: "automated-decisions",
      heading: "Automated decisions and AI",
      body: [
        "We do not make decisions with legal or similarly significant effects about anyone solely by automated processing.",
        "AI features are optional and stay off until the academy turns them on. A person approves their output before it is used, medical and safeguarding records are excluded, and no third-party AI provider may train its models on academy data.",
      ],
    },
    {
      anchor: "contact",
      heading: "Contact",
      body: [
        ADDRESS,
        `Send privacy questions and requests to ${CONTACT_EMAIL}. We have not appointed a data protection officer; this address reaches the team responsible for data protection.`,
      ],
    },
    {
      anchor: "changes",
      heading: "Changes to this policy",
      body: [
        "We will update this policy when our practices or the law change, and show the date of the latest version at the top. We will tell academies and account holders about material changes in advance, by email or in the console.",
      ],
    },
  ],
});

/* ------------------------------------------------------------------- DPA */

const DPA = legal({
  slug: "dpa",
  title: "Data processing agreement",
  summary:
    "The data processing terms between Figentra Technologies FZ-LLC (processor), which operates Academorix, and your academy (controller).",
  shortVersion: [
    "Your academy is the controller of its data. Figentra Technologies FZ-LLC is the processor.",
    "We process personal data only on your documented instructions: the Terms, this DPA and your use of the Service.",
    "Our sub-processors are listed. You get 30 days' notice before a change, and you can object.",
    "We notify you of a personal data breach without undue delay.",
    "Children's, medical and safeguarding data get extra protection and are never used for analytics or AI.",
    "When the contract ends, you can export your data for 30 days. Then we delete it.",
  ],
  clauses: [
    {
      anchor: "scope",
      heading: "Parties and scope",
      body: [
        `This Data Processing Agreement (“DPA”) forms part of the Terms of service between the Academy and Figentra Technologies FZ-LLC (“Figentra”, “we”). ${ENTITY}`,
        "It applies whenever we process personal data on the Academy's behalf in providing the Service (“Customer Personal Data”).",
        "“Data Protection Law” means the UAE Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data, the Saudi Personal Data Protection Law and its implementing regulations, and any other data protection law that applies to Customer Personal Data. Terms such as controller, processor, personal data, sensitive personal data and personal data breach have the meanings given in Data Protection Law. Capitalised terms not defined here have the meanings given in the Terms.",
        `Academies that need a countersigned copy can request one at ${CONTACT_EMAIL}.`,
      ],
    },
    {
      anchor: "roles",
      heading: "Roles and responsibilities",
      body: [
        "The Academy is the controller of Customer Personal Data, and we are its processor. If the Academy acts as a processor for another controller, we are its sub-processor, and the Academy is responsible for passing on that controller's instructions.",
        "The Academy is responsible for having a lawful basis for the processing, for giving privacy notices to athletes, guardians and staff, for obtaining guardians' consent where required, and for making sure its instructions comply with Data Protection Law.",
      ],
    },
    {
      anchor: "instructions",
      heading: "Processing on instructions",
      body: [
        "We process Customer Personal Data only on the Academy's documented instructions. Those instructions are the Terms, this DPA, any Order Form, and the Academy's configuration and use of the Service.",
        "We will tell the Academy if, in our opinion, an instruction breaches Data Protection Law. If the law requires us to process data in another way, we will tell the Academy first, unless the law prohibits that.",
      ],
    },
    {
      anchor: "confidentiality",
      heading: "Confidentiality of personnel",
      body: [
        "Only personnel who need access to provide the Service can access Customer Personal Data. They are bound by confidentiality obligations and trained in handling personal data. Staff access to production is limited to named people, time-bound and reviewed.",
      ],
    },
    {
      anchor: "security",
      heading: "Security",
      body: [
        "We implement and maintain the technical and organisational measures in Annex B, which are appropriate to the risk. We may update them, provided the overall level of protection does not decrease.",
        "We do not currently hold ISO/IEC 27001 or SOC 2 certification. Our Trust Center shows the certifications we plan to pursue.",
      ],
    },
    {
      anchor: "children-special-category",
      heading: "Children's data and special-category data",
      body: [
        "Customer Personal Data includes data about children and may include sensitive personal data. In addition to the rest of this DPA:",
        [
          "medical data is stored in a separate, isolated database, and access is limited by role and, for coaches, to emergency information around the time of a session;",
          "safeguarding records are restricted to staff the Academy designates;",
          "medical and safeguarding data are never used for analytics, advertising, AI features or aggregated statistics;",
          "children's names, photos and medical information are never sent to analytics tools, and session replay never runs on medical or safeguarding screens;",
          "the Service records guardians' consent for each purpose (photos, video, medical sharing, data sharing and marketing), and its features respect those choices;",
          "every access to an athlete's record is written to a tamper-evident audit log, which guardians can see for their own child.",
        ],
      ],
    },
    {
      anchor: "sub-processors",
      heading: "Sub-processors",
      body: [
        "The Academy authorises us to engage the sub-processors listed in Annex C. We bind each one by a written contract to data protection obligations no less protective than this DPA, and we remain responsible for their performance.",
        "We will give at least 30 days' notice of a new or replacement sub-processor, by email and in our Trust Center. The Academy may object on reasonable data protection grounds within that period. If we cannot resolve the objection, the Academy may end the affected part of the Service, and we will refund prepaid fees for the period after it ends.",
      ],
    },
    {
      anchor: "transfers",
      heading: "Data location and international transfers",
      body: [
        `Customer Personal Data is hosted in ${REGION}, as disclosed in our Trust Center. We will tell the Academy before moving its data to another hosting region.`,
        "Where a sub-processor processes Customer Personal Data outside the country where it is hosted, we make sure the transfer is permitted by Data Protection Law: to a country with an adequate level of protection, with appropriate safeguards such as contractual clauses, or under another lawful basis. This includes, where they apply, the Saudi regulations on transferring personal data outside the Kingdom.",
      ],
    },
    {
      anchor: "assistance",
      heading: "Assisting the Academy",
      body: [
        "The Service includes tools to find, export, correct and delete Customer Personal Data, so the Academy can answer data subject requests. If we receive a request directly, we will pass it to the Academy promptly and will not answer it ourselves unless the Academy authorises us.",
        "We will give the Academy reasonable help with data protection impact assessments, consultations with regulators, and records of processing, taking into account the nature of the processing and the information available to us.",
      ],
    },
    {
      anchor: "breaches",
      heading: "Personal data breaches",
      body: [
        "We will notify the Academy of a personal data breach affecting Customer Personal Data without undue delay, and in any event within [48 hours — for counsel to confirm] of becoming aware of it.",
        "The notice will describe, as far as we know at the time, the nature of the breach, the categories and approximate number of people and records affected, the likely consequences, the measures taken or proposed, and a contact point. We will update it as we learn more.",
        "The Academy decides whether to notify regulators, such as the UAE Data Office or SDAIA, and the people affected. We will help it do so, bearing in mind that the Saudi PDPL's implementing regulations require notice to the regulator within 72 hours. Our notice is not an admission of fault.",
      ],
    },
    {
      anchor: "deletion",
      heading: "Return and deletion",
      body: [
        "The Academy can export Customer Personal Data at any time during the subscription and for 30 days after it ends. After that, we delete Customer Personal Data within 90 days, unless the law requires us to keep it. Backups are overwritten on their normal cycle and protected until then.",
        "On request, we will confirm the deletion in writing.",
      ],
    },
    {
      anchor: "audits",
      heading: "Information and audits",
      body: [
        "We will make available the information reasonably needed to show that we comply with this DPA. We will answer the Academy's security questionnaire once a year and share a summary of our independent penetration test when one is available.",
        "If a regulator requires it, or after a personal data breach, the Academy may audit our compliance, on at least 30 days' notice, during business hours, at its own cost and under confidentiality, in a way that does not put other customers' data at risk.",
      ],
    },
    {
      anchor: "authority-requests",
      heading: "Requests from authorities",
      body: [
        "If a public authority asks us for Customer Personal Data, we will direct it to the Academy where possible, tell the Academy unless the law prohibits it, and disclose only what we are legally required to disclose.",
      ],
    },
    {
      anchor: "term-liability",
      heading: "Term, liability and precedence",
      body: [
        "This DPA applies for as long as we process Customer Personal Data. Each party's liability under this DPA is subject to the limitations in the Terms [— for counsel to confirm]. If this DPA conflicts with the Terms on anything about personal data, this DPA prevails.",
      ],
    },
    {
      anchor: "annex-a",
      heading: "Annex A — Details of the processing",
      body: [
        "Subject matter and nature: hosting and processing Customer Personal Data to provide the Service, including storage, retrieval, display, transmission, analysis within the Service, and deletion.",
        "Duration: the subscription, plus the export and deletion periods in section 11. Frequency: continuous.",
        "Purposes: running the Academy's programmes, including scheduling, attendance, athlete development, communications, safety and safeguarding, payments, and reporting.",
        "Data subjects:",
        [
          "athletes, including children;",
          "guardians and other family members;",
          "people authorised to collect athletes;",
          "the Academy's staff, coaches and volunteers;",
          "prospective members and their guardians (leads and trial bookings).",
        ],
        "Categories of personal data:",
        [
          "identity and contact details;",
          "athlete profile, squad, attendance, progress, goals, awards and match data;",
          "photos and video, where consent is recorded;",
          "consent records, messages and notifications;",
          "fees, payments and ledger records;",
          "staff qualifications and background-check status;",
          "wearable data, where a guardian connects a device.",
        ],
        "Sensitive personal data: medical data (allergies, conditions, injuries, clearance and emergency information) and safeguarding records, with the protections in section 6.",
      ],
    },
    {
      anchor: "annex-b",
      heading: "Annex B — Security measures",
      body: [
        "We maintain at least these measures:",
        [
          "encryption in transit (TLS) and at rest for databases, backups and file storage;",
          "separation of each academy's data in the application and again in the database, so that a missed filter returns nothing;",
          "medical data in its own isolated database;",
          "role-based access inside the Service, and least-privilege, time-bound, reviewed staff access to production;",
          "multi-factor sign-in, which academies can require for every administrator;",
          "a tamper-evident audit log of access to athlete records;",
          "automated backups, with restores rehearsed;",
          "secrets held in a managed secret store, never in code;",
          "consent-gated, masked analytics that never receive children's personal data;",
          "an incident response process with the breach notice in section 10.",
        ],
      ],
    },
    {
      anchor: "annex-c",
      heading: "Annex C — Sub-processors",
      body: [
        "Sanity and Google Analytics 4 serve our website only and do not receive Customer Personal Data. The sub-processors are:",
        SUB_PROCESSORS,
        SUB_PROCESSORS_NOTE,
      ],
    },
    {
      anchor: "contact",
      heading: "Contact",
      body: [
        ADDRESS,
        `Legal and data protection: ${CONTACT_EMAIL}. We have not appointed a data protection officer.`,
      ],
    },
  ],
});

/* --------------------------------------------------------------- cookies */

const COOKIES = legal({
  slug: "cookies",
  title: "Cookie policy",
  summary:
    "Which cookies and similar storage the Academorix website and console use, why, and how to change your choices.",
  shortVersion: [
    "We use a few strictly necessary cookies and similar storage to run the website and the console and to remember your choices.",
    "Analytics (Google Analytics 4 and Cloudflare Web Analytics on the website, PostHog on the website and console) and error reports (Sentry, on the website) load only after you say yes.",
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
          "Cloudflare Web Analytics, on the website only: a page-view measurement script that sets no cookies and stores nothing on your device.",
          "Sentry, on the website: error reports with no personal data (no user, IP address, cookies or session replay), hosted in the EU. It sets no cookies.",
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
});

/* -------------------------------------------------------- delete account */

/** Facts from `services/platform/identity/account-deletion.ts` and `account-erase-job.ts`; retention from PRIVACY. */
const DELETE_ACCOUNT = legal({
  slug: "delete-account",
  title: "Delete your account",
  summary:
    "How to delete your Academorix account, in the app or by email, what we delete and what is kept.",
  shortVersion: [
    "In the app: Me → Settings → Delete account.",
    `Without the app: write to ${CONTACT_EMAIL} from the email address on your account.`,
    "Sign-in stops at once. We erase your account data 30 days later.",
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
        "When you ask, we end all your sessions and refuse new sign-ins. 30 days later we erase your account data:",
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
});

export const LEGAL: LegalDoc[] = [TERMS, PRIVACY, DPA, COOKIES, DELETE_ACCOUNT];
