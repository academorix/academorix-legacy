/**
 * New section types of the "apps" area (`/download`, canvas v43 boards LandDownload and
 * LandDownloadStates) — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/apps.constant.ts` field for field.
 *
 * Store and download links are never content: they come from the site config and the newest
 * desktop release on the download host. Words with `{tokens}` are filled by the site; keep the
 * tokens in every language.
 */
import {
  defineSection,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
} from "#constants/schema-types/helpers.constant";

const req = { required: true };

const PLATFORMS = [
  { title: "Mac", value: "mac" },
  { title: "Windows", value: "windows" },
  { title: "Linux (shown once a release has a Linux file)", value: "linux" },
  { title: "iPhone and iPad", value: "ios" },
  { title: "Android", value: "android" },
];

const leadSteps = (name: string, member: string, title: string) =>
  objList(
    name,
    member,
    [
      str("lead", { required: true, description: "Bold start, e.g. Chrome or Edge:" }),
      text("text", { required: true, rows: 2 }),
    ],
    { required: true, title, preview: { select: { title: "lead", subtitle: "text" } } },
  );

const launchSteps = objList(
  "steps",
  "downloadLaunchStep",
  [
    str("lead", { required: true, description: "Bold start, e.g. Mac:" }),
    text("text", { required: true, rows: 2 }),
    str("platform", {
      list: [
        { title: "Mac", value: "mac" },
        { title: "Windows", value: "windows" },
        { title: "Linux (shown once a release has a Linux file)", value: "linux" },
      ],
    }),
  ],
  {
    required: true,
    title: "First launch steps",
    preview: { select: { title: "lead", subtitle: "text" } },
  },
);

const downloadHub = defineSection(
  "downloadHub",
  "Download: hero and devices",
  [
    text("body", { required: true, rows: 3 }),
    text("bodyLinux", {
      rows: 3,
      description: "The same line naming Linux: used once a release carries a Linux file.",
    }),
    obj(
      "lead",
      [
        str("title", {
          required: true,
          description: "{platform}, e.g. Get Academorix for {platform}.",
        }),
        str("fallbackTitle", { required: true, description: "While the device is unknown." }),
        text("fallbackBody", { required: true, rows: 2 }),
        str("release", { required: true, description: "{version}, {date}." }),
        str("macNote", { required: true, description: "After the release line on a Mac." }),
        str("macSigned", { required: true, description: "The chip on a Mac." }),
        typed("whatsNew", "linkRef", {
          required: true,
          description: "{version} in the label; the release notes.",
        }),
        str("others", { required: true, description: "The quiet link to the cards below." }),
      ],
      { required: true, title: "The panel for the visitor's device" },
    ),
    obj(
      "devices",
      [
        str("anchor", {
          required: true,
          regex: { pattern: /^[a-z0-9-]+$/, name: "kebab-case" },
        }),
        str("eyebrow"),
        str("title", req),
        str("titleMark"),
        text("lede", { rows: 2 }),
      ],
      { required: true, title: "Choose your device (heading)" },
    ),
    objList(
      "platforms",
      "downloadPlatform",
      [
        str("platform", { required: true, list: PLATFORMS }),
        str("name", req),
        str("audience", req),
        str("requirements", req),
      ],
      {
        required: true,
        min: 4,
        max: 5,
        preview: { select: { title: "name", subtitle: "audience" } },
      },
    ),
    str("download", { required: true, description: "{platform}." }),
    str("comingSoon", req),
    str("notify", { required: true, description: "A desktop app with no installer yet." }),
    str("requirementsLabel", req),
    str("appImage", req),
    str("deb", req),
    obj(
      "phone",
      [
        str("title", req),
        str("audience", req),
        str("requirements", req),
        str("free", req),
        str("qrCaption", req),
        str("qrAlt", req),
      ],
      { required: true, title: "Phone apps card" },
    ),
    obj(
      "web",
      [
        str("title", req),
        str("audience", req),
        text("body", { required: true, rows: 2 }),
        leadSteps("steps", "downloadWebStep", "Steps"),
        text("note", { rows: 2 }),
        typed("cta", "linkRef", { required: true, description: "Opens the console (console:/)." }),
      ],
      { required: true, title: "Browser card" },
    ),
    obj(
      "art",
      [
        typed("console", "productShot", {
          required: true,
          description: "The console fragment in its window (LandDownload hero).",
        }),
        typed("phone", "productShot", {
          required: true,
          description: "The app on the phone, cut by the hero (the store buttons sit under it).",
        }),
      ],
      { title: "Hero picture: the console window and the phone" },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The page's hero with a panel for the visitor's own device beside the console window and the phone, then a card per platform. Links come from the site config.",
  },
);

const downloadFiles = defineSection(
  "downloadFiles",
  "Download: desktop files",
  [
    text("body", { required: true, rows: 2 }),
    str("version", { required: true, description: "{version}." }),
    str("released", { required: true, description: "{date}." }),
    typed("releaseNotes", "linkRef", req),
    obj(
      "columns",
      [
        str("file", req),
        str("for", req),
        str("size", { description: "Shown when the release lists file sizes." }),
        str("checksum", req),
        str("download", req),
      ],
      { required: true },
    ),
    obj(
      "kinds",
      [
        str("dmg", req),
        str("windowsX64", req),
        str("windowsArm", req),
        str("appImage", req),
        str("deb", req),
        str("mac", req),
        str("windows", req),
        str("linux", req),
      ],
      { required: true, title: "What each file is for" },
    ),
    str("downloadLabel", req),
    str("downloadName", { required: true, description: "{file}." }),
    str("copyName", { required: true, description: "{file}." }),
    str("copied", req),
    text("fine", { required: true, rows: 2 }),
    text("unavailable", { required: true, rows: 2, description: "While no release exists." }),
  ],
  {
    requireTitle: true,
    description: "Every installer of the newest desktop release with its SHA-256 checksum.",
  },
);

const downloadStart = defineSection(
  "downloadStart",
  "Download: what you get and the first launch",
  [
    str("benefitsEyebrow"),
    str("benefitsTitle", req),
    strList("benefits", req),
    str("stepsEyebrow"),
    str("stepsTitle", req),
    launchSteps,
  ],
  { description: "Two columns: what the desktop app adds, and the first launch step by step." },
);

const downloadTour = defineSection(
  "downloadTour",
  "Download: install and first launch shots",
  [typedList("shots", "productShot", { required: true, min: 2, max: 8 })],
  {
    requireTitle: true,
    description: "The desktop app's screens, two by two, each with a caption.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  downloadHub,
  downloadFiles,
  downloadStart,
  downloadTour,
];
