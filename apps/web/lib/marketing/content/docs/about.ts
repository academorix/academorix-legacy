/**
 * The About page (`page-about`). Story, beliefs, the company behind Academorix, where we
 * operate, how we build and how to reach us — in brand patterns and the kit's spot
 * illustrations, never an empty picture box.
 *
 * The "Who we are" wording stays in step with the legal pages and the footer's legal notice
 * (Figentra Technologies FZ-LLC, Ras Al Khaimah, UAE).
 */
import { TRIAL_DAYS } from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../site";
import type { PageDoc } from "../schema";

export const ABOUT: PageDoc = {
  _type: "page",
  _id: "page.about",
  slug: "about",
  path: "/about",
  title: "About",
  seo: {
    title: "About",
    description: "Why we're building the operating system for sports academies.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "About",
      title: "Built for the people who run the session",
      titleMark: "session",
      body: "Academorix exists so coaches coach, families know what's happening, athletes see their progress, and owners run a calm, safe, solvent academy.",
      visual: "none",
      pattern: "pitch",
    },
    {
      _type: "aboutStory",
      _key: "story",
      eyebrow: "Our story",
      title: "Why sports academies",
      paragraphs: [
        "Academies run on a patchwork of spreadsheets, group chats and payment links. It works until it doesn't — a missed pickup, a lost medical note, a term of unpaid invoices. We think the people responsible for children's sport deserve software made for exactly that.",
        "So we are building one place for the whole academy: an app for coaches, families and athletes, and a console for the people who run it. Every screen starts from a real job, from the register at the poolside to the receipt at the end of term.",
      ],
      illustration: "onboarding",
      quote: "Less admin at the touchline. More time for the session.",
    },
    {
      _type: "aboutBeliefs",
      _key: "beliefs",
      eyebrow: "What we believe",
      title: "Three commitments shape every screen",
      titleMark: "every screen",
      items: [
        {
          title: "Every sport, no forks",
          body: "The platform speaks each sport's language — its sessions, squads, scores and cards — without special-case code.",
          pictogram: "sport-other",
        },
        {
          title: "Safety the product enforces",
          body: "Safe pickup, consent and access rules are checked by the software, not written in a policy nobody reads.",
          pictogram: "guardian",
        },
        {
          title: "Families never pay for the app",
          body: "Academies subscribe. Guardians and athletes use the app free of charge, in English or Arabic.",
          pictogram: "payment",
        },
      ],
    },
    {
      _type: "aboutCompany",
      _key: "company",
      eyebrow: "Company",
      title: "Who we are, and where",
      titleMark: "where",
      company: {
        heading: "Who we are",
        paragraphs: [
          "Academorix is a brand of Figentra Technologies FZ-LLC, a software company licensed by the Ras Al Khaimah Economic Zone Authority (RAKEZ) in the United Arab Emirates, under Services Licence No. 47034892.",
        ],
        details: [
          { label: "Company", value: "Figentra Technologies FZ-LLC" },
          { label: "Registered in", value: "Ras Al Khaimah, United Arab Emirates" },
          { label: "Licence", value: "RAKEZ Services Licence No. 47034892" },
        ],
      },
      regions: {
        heading: "Where we operate",
        body: "We're building with our first academies in the Gulf, in English and Arabic from day one, with prices in UAE dirhams, Saudi riyals or US dollars.",
        places: ["United Arab Emirates", "Saudi Arabia", "Across the Gulf"],
        languages: ["English", "Arabic"],
      },
      contact: {
        heading: "Contact",
        body: "Questions about Academorix, a partnership or your data — write to us and a person replies.",
        items: [
          { label: "General enquiries", email: "hello@academorix.com" },
          { label: "Legal and data protection", email: "legal@academorix.com" },
        ],
      },
    },
    {
      _type: "featureGrid",
      _key: "build",
      eyebrow: "How we build",
      title: "Safe, private, and made for every sport",
      titleMark: "every sport",
      columns: 3,
      items: [
        {
          title: "Safety first",
          body: "Safe pickup, enforced consent and ratio checks are in every plan, because an academy is responsible for children.",
          pictogram: "guardian",
        },
        {
          title: "Private by design",
          body: "Access follows each person's role, families can see who viewed their child's data, and child data stays out of product analytics.",
          pictogram: "report",
        },
        {
          title: "Every sport",
          body: "Pitches, pools, dojos and courts share one platform, each with its own words and its own progress card.",
          pictogram: "sport-other",
        },
      ],
      link: { label: "Visit the Trust center", href: "/trust" },
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Help shape Academorix",
      body: `Our first academies shape what we build next. Start a ${TRIAL_DAYS}-day free trial, or see it with your own squads in a demo.`,
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF },
    },
  ],
};
