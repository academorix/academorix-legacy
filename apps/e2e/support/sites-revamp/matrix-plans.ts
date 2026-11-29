import { expect, type Browser, type Locator, type Page } from "@playwright/test";

import type { KindRow } from "./matrix";
import type { Owner } from "./matrix-run";

/*
 * How journey 8 drives each section kind through the editor's real panel: the library card to add,
 * the fields to fill (in the language the editor is showing) and what the public page must show.
 * `fill` runs once in Arabic and once in English: a text field gets that language's words, a field
 * that is not language specific (a link, a date) is set the first time and left alone after.
 */

export interface FillCtx {
  page: Page;
  editor: Locator;
  lang: "ar" | "en";
  /** The words to type in this language (unique to the run). */
  text: string;
  tag: string;
  owner: Owner;
  id: string;
}

export interface RecordsCtx {
  page: Page;
  owner: Owner;
  id: string;
  tag: string;
  text: { ar: string; en: string };
  browser: Browser;
  row: KindRow;
}

export interface Plan {
  /** The library card's name in the Add a section dialog. */
  card: string;
  fill: (c: FillCtx) => Promise<void>;
  /** What the canvas frame holds for this language's words (default: the words). */
  canvasText?: (lang: "ar" | "en", text: string) => string;
  /** What the public section holds for this language's words (default: the words). */
  publicText?: (lang: "ar" | "en", text: string) => string;
  /** Data driven kinds: change the owner's record and see the site follow; the empty state. */
  records?: (c: RecordsCtx) => Promise<void>;
  /** Before the editor opens: put the academy's own records in place; returns what puts them back. */
  prepare?: (c: {
    owner: Owner;
    tag: string;
    text: { ar: string; en: string };
  }) => Promise<() => Promise<void>>;
  /**
   * "refused": the section cannot be published empty (it needs records or pictures only the app,
   * the guardian or an upload can give): the journey proves Publish says so in words and the live
   * site stays as it was. "leaves-out": publishes, and the public page draws nothing for it.
   */
  public?: "refused" | "leaves-out";
  /** Skip the canvas check (the canvas has no words of this kind to find). */
  noCanvas?: boolean;
  timeout?: number;
}

/** The words the journey types, per language: Arabic in Arabic letters, English in English. */
export const words = (kind: string, tag: string): { ar: string; en: string } => ({
  ar: `مثال ${tag}`,
  en: `Matrix ${kind} ${tag}`,
});

/** A textbox of the end panel by its label (the first match; labels carry "(optional)"). */
export const box = (editor: Locator, label: RegExp | string): Locator =>
  editor.getByRole("textbox", { name: label }).first();

export async function type(editor: Locator, label: RegExp | string, value: string): Promise<void> {
  const field = box(editor, label);
  await expect(field).toBeVisible();
  await field.fill(value);
}

/** The public page's words for a label that the journey typed. */
const same = (_lang: "ar" | "en", t: string): string => t;

/** A date-time field of the end panel (segments: month, day, year, hour, minute), typed digit by digit. */
export async function typeWhen(
  editor: Locator,
  label: RegExp | string,
  digits: string,
): Promise<void> {
  const group = editor.getByRole("group", { name: label }).first();
  await expect(group).toBeVisible();
  await group.getByRole("spinbutton").first().click();
  await group.page().keyboard.type(digits, { delay: 40 });
}

/** Month, day, year digits `days` from now, for a date field (the field is month first). */
export const inDays = (days: number): string => {
  const d = new Date(Date.now() + days * 86_400_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${d.getUTCFullYear()}`;
};

/**
 * A live section: choose the first record in the drawer and give it the public name in both
 * languages (the drawer shows both at once), then the section's own title in this language.
 */
async function chooseFirst(c: FillCtx, kind: string): Promise<void> {
  const { page, editor, lang, tag } = c;
  if (lang === "ar") {
    await editor
      .getByRole("button", { name: /^Choose / })
      .first()
      .click();
    const drawer = page.getByRole("dialog", { name: /^Choose / });
    await expect(drawer).toBeVisible();
    await drawer.getByRole("checkbox").first().check({ force: true });
    const w = words(kind, tag);
    await drawer
      .getByRole("textbox", { name: "Public name, English" })
      .first()
      .fill(`${w.en} name`);
    await drawer.getByRole("textbox", { name: "Public name, العربية" }).first().fill(`${w.ar} اسم`);
    await drawer.getByRole("button", { name: /^Use / }).click();
    await expect(drawer).toBeHidden();
  }
  await type(editor, /^Title/, c.text);
}

const live = (kind: string, card: string, extra: Partial<Plan> = {}): Plan => ({
  card,
  fill: (c) => chooseFirst(c, kind),
  ...extra,
});

/** A file the Download kind can take: the smallest valid PDF. */
export const TINY_PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF\n",
);

/** The first title-like textbox plus the fields a kind needs to be publishable. */
export const PLANS: Record<string, Plan> = {
  hero: { card: "Hero", fill: async ({ editor, text }) => type(editor, /^Title/, text) },
  text: {
    card: "Text",
    fill: async ({ editor, text }) => {
      await type(editor, /^Title/, text);
      await type(editor, /^Text$/, `${text} body`);
    },
  },
  features: {
    card: "Features",
    fill: async ({ editor, text }) => {
      await type(editor, /^Title/, text);
      await type(editor, /^Highlight/, `${text} highlight`);
    },
  },
  numbers: {
    card: "Numbers",
    fill: async ({ editor, text, tag }) => {
      await type(editor, /^Number$/, tag);
      await type(editor, /^What it means/, text);
    },
  },
  faq: {
    card: "Questions and answers",
    fill: async ({ editor, text }) => {
      await type(editor, /^Title/, text);
      await type(editor, /^Question/, `${text} question`);
      await type(editor, /^Answer/, `${text} answer`);
    },
  },
  cta: {
    card: "Call to action",
    fill: async ({ editor, text }) => {
      await type(editor, /^Title/, text);
      await type(editor, /^Label$/, `${text} go`);
    },
  },
  contact: {
    card: "Contact details",
    fill: async ({ editor, text }) => {
      await type(editor, /^Title/, text);
      await type(editor, /^Email/, "front.desk@dunes-swim.example");
    },
  },
  map: {
    card: "Map link",
    fill: async ({ editor, text }) => {
      await type(editor, /^Title/, text);
      await type(editor, /^Maps link/, "https://www.google.com/maps/place/Dubai+Sports+City");
    },
  },
  form: {
    card: "Book a trial",
    fill: async ({ editor, text }) => type(editor, /^Words above the form/, text),
  },
  app: {
    card: "App download",
    fill: async ({ editor, text }) => type(editor, /^Title/, text),
  },
  events: {
    card: "Camps and events",
    fill: async ({ editor, text, lang }) => {
      await type(editor, /^Title/, text);
      await type(editor, /^Event name/, `${text} event`);
      if (lang === "ar") {
        await typeWhen(editor, /^Starts$/, "122720271000");
        await typeWhen(editor, /^Ends$/, "122720271200");
      }
      await type(editor, /^Venue name/, `${text} venue`);
      await type(editor, /^Street address/, `${text} street`);
    },
  },
  openday: {
    card: "Open day banner",
    fill: async ({ editor, text, lang }) => {
      await type(editor, /^Title/, text);
      if (lang === "ar") await typeWhen(editor, /^Day/, inDays(5));
    },
  },
  partners: {
    card: "Partners",
    fill: async ({ editor, text, lang }) => {
      await type(editor, /^Title/, text);
      if (lang === "ar") await editor.getByRole("button", { name: "Add an organisation" }).click();
      await type(editor, /^Name$/, `${text} partner`);
    },
  },
  video: {
    card: "Video",
    fill: async ({ editor, text }) => {
      await type(editor, /^Video link/, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      await type(editor, /^Title/, text);
    },
  },
  social: {
    card: "Social post",
    fill: async ({ editor, text }) => {
      await type(editor, /^Post link/, "https://www.instagram.com/p/Cabc123xyz/");
      await type(editor, /^Title/, text);
    },
  },
  download: {
    card: "Download",
    fill: async ({ page, editor, text, lang }) => {
      await type(editor, /^Title/, text);
      if (lang === "ar") {
        const chooser = page.waitForEvent("filechooser");
        await editor.getByRole("button", { name: "Choose a PDF" }).first().click();
        await (
          await chooser
        ).setFiles({ name: "camp-timetable.pdf", mimeType: "application/pdf", buffer: TINY_PDF });
        await expect(editor.getByText(/camp-timetable\.pdf/)).toBeVisible({ timeout: 60_000 });
      }
      await type(editor, /^Button words/, `${text} download`);
    },
  },
  quotes: {
    card: "Parent quotes",
    public: "refused",
    noCanvas: true,
    fill: async ({ editor, text }) => type(editor, /^Title/, text),
  },
  gallery: {
    card: "Gallery",
    public: "refused",
    noCanvas: true,
    fill: async ({ editor, text }) => type(editor, /^Title/, text),
  },
  results: {
    card: "Results",
    fill: async ({ editor, text, lang }) => {
      await type(editor, /^Section title/, text);
      if (lang === "ar")
        await editor.getByRole("checkbox", { name: "Show Junior tennis" }).check({ force: true });
    },
  },
  programmes: live("programmes", "Programmes"),
  schedule: live("schedule", "Timetable"),
  trials: live("trials", "Trials"),
  fees: live("fees", "Fees and offers"),
  branches: live("branches", "Branches"),
  coaches: live("coaches", "Coaches"),
  news: {
    card: "News",
    prepare: async ({ owner, tag, text }) => {
      const made = await owner.send<any>("POST", "/marketing/site/v2/news", {
        post: {
          title: { en: `${text.en} post`, ar: `${text.ar} خبر` },
          topic: "academy",
          body: { en: `Matrix news body ${tag}`, ar: `نص الخبر ${tag}` },
          cover: null,
          images: [],
          author: null,
          links: [],
        },
      });
      if (made.status >= 300)
        throw new Error(`news post: ${made.status} ${JSON.stringify(made.body).slice(0, 200)}`);
      const id = made.body.id as string;
      const pub = await owner.send<any>("POST", `/marketing/site/v2/news/${id}/publish`, {
        version: made.body.version,
      });
      if (pub.status >= 300)
        throw new Error(`news publish: ${pub.status} ${JSON.stringify(pub.body).slice(0, 200)}`);
      return async () => {
        await owner.send("DELETE", `/marketing/site/v2/news/${id}`);
      };
    },
    fill: async ({ editor, text }) => type(editor, /^Title/, text),
  },
};

export { same };
