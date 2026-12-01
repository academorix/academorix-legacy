import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * Store text: every permission string in app.json (the config plugins' options and the iOS
 * Info.plist keys) names what the permission is for in plain words and never mentions a feature
 * that is off for the pilot (Academorix AI, voice messages, dictation). The store review reads
 * these strings against the features the build ships.
 */

const expo = JSON.parse(readFileSync(new URL("../../app.json", import.meta.url), "utf8")).expo;

/** Every string that the OS shows as a permission reason. */
function permissionTexts() {
  const out = [];
  for (const plugin of expo.plugins ?? []) {
    if (!Array.isArray(plugin)) continue;
    const [name, options = {}] = plugin;
    for (const [key, value] of Object.entries(options))
      if (typeof value === "string" && /permission$/i.test(key))
        out.push({ at: `${name}.${key}`, value });
  }
  for (const [key, value] of Object.entries(expo.ios?.infoPlist ?? {}))
    if (typeof value === "string" && key.endsWith("UsageDescription")) out.push({ at: key, value });
  return out;
}

const OFF_FOR_PILOT = /\b(AI|voice|dictat\w*|assistant|Sidekick)\b/i;

describe("app.json permission texts", () => {
  it("finds the permission strings it is meant to check", () => {
    const where = permissionTexts().map((t) => t.at);
    expect(where).toEqual(
      expect.arrayContaining([
        "expo-audio.microphonePermission",
        "expo-speech-recognition.microphonePermission",
        "expo-speech-recognition.speechRecognitionPermission",
        "expo-camera.cameraPermission",
        "expo-calendar.calendarPermission",
        "expo-local-authentication.faceIDPermission",
      ]),
    );
  });

  it("names no feature that is off for the pilot", () => {
    for (const { at, value } of permissionTexts()) {
      expect(value, at).not.toMatch(OFF_FOR_PILOT);
      expect(value.trim().length, at).toBeGreaterThan(10);
    }
  });

  it("asks for the microphone in neutral words", () => {
    const mic = permissionTexts().filter((t) => /microphone/i.test(t.at));
    expect(mic.length).toBeGreaterThan(0);
    for (const { at, value } of mic)
      expect(value, at).toBe("Used when you choose to record audio.");
  });
});

/*
 * Every iOS permission reason in the app's 15 languages (English is the base text above). Expo
 * writes each `locales.<code>.ios` block to `<code>.lproj/InfoPlist.strings`, so iOS shows the
 * reason in the person's language. Codes follow apps/academorix/help/src/internal/standards/oversight-languages.md.
 *
 * The keys are the Info.plist usage descriptions the config writes (plugins in node_modules):
 * expo-audio / expo-speech-recognition the microphone and speech keys; expo-camera and
 * expo-image-picker NSCameraUsageDescription, expo-image-picker NSPhotoLibraryUsageDescription;
 * expo-calendar with `writeOnlyAccess: true` NSCalendarsUsageDescription (calendarPermission) and
 * NSCalendarsWriteOnlyAccessUsageDescription (writeOnlyCalendarPermission), and no reminders key
 * (`remindersPermission: false` deletes it); expo-local-authentication NSFaceIDUsageDescription
 * (expo-secure-store has no text of its own, so it keeps this one); ios.infoPlist
 * NFCReaderUsageDescription. The microphone key that expo-camera and expo-image-picker could write
 * is turned off there (`microphonePermission: false`).
 */
const OTHER_LANGUAGES = [
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
];
const MIC = "NSMicrophoneUsageDescription";
const SPEECH = "NSSpeechRecognitionUsageDescription";
const CAMERA = "NSCameraUsageDescription";
const PHOTOS = "NSPhotoLibraryUsageDescription";
const CALENDAR = "NSCalendarsUsageDescription";
const CALENDAR_WRITE_ONLY = "NSCalendarsWriteOnlyAccessUsageDescription";
const FACE_ID = "NSFaceIDUsageDescription";
const NFC = "NFCReaderUsageDescription";
const KEYS = [MIC, SPEECH, CAMERA, PHOTOS, CALENDAR, CALENDAR_WRITE_ONLY, FACE_ID, NFC];
/** Words kept as they are in every language. */
const KEPT_AS_IS = /Academorix|Face ID/g;
/** Languages not written in Latin letters: their text must be in their own script. */
const SCRIPT = {
  ar: /\p{Script=Arabic}/u,
  fa: /\p{Script=Arabic}/u,
  ur: /\p{Script=Arabic}/u,
  hi: /\p{Script=Devanagari}/u,
  bn: /\p{Script=Bengali}/u,
  ml: /\p{Script=Malayalam}/u,
  ru: /\p{Script=Cyrillic}/u,
  "zh-Hans": /\p{Script=Han}/u,
};
const ENGLISH = {
  [MIC]: "Used when you choose to record audio.",
  [SPEECH]: "Used when you choose to turn speech into text.",
  [CAMERA]:
    "Academorix uses the camera to scan pickup and check-in codes at the academy desk, and to take photos of the people collecting your child.",
  [PHOTOS]:
    "Academorix opens your photos so you can add a picture of a pickup person or attach a document.",
  [CALENDAR]:
    "Academorix adds your child's sessions and matches to your calendar, only when you tap Add to calendar.",
  [CALENDAR_WRITE_ONLY]:
    "Academorix adds your child's sessions and matches to your calendar when you tap Add to calendar. It never reads your other events.",
  [FACE_ID]:
    "Academorix uses Face ID to unlock the app and to confirm payments, so only you can pay or see your family's details.",
  [NFC]: "Academorix reads a member's wristband or card to check them in at the gate.",
};

/** The options a plugin entry in app.json was given. */
function pluginOptions(name) {
  const entry = (expo.plugins ?? []).find((p) => (Array.isArray(p) ? p[0] : p) === name);
  return Array.isArray(entry) ? (entry[1] ?? {}) : {};
}

describe("app.json permission texts in every language", () => {
  const locales = expo.locales ?? {};

  it("has the 14 other languages and nothing else", () => {
    expect(Object.keys(locales).sort()).toEqual([...OTHER_LANGUAGES].sort());
  });

  it("keeps the base texts of the microphone and speech plugins in English", () => {
    const base = Object.fromEntries(
      permissionTexts()
        .filter((t) => t.at.startsWith("expo-speech-recognition."))
        .map((t) => [t.at.split(".")[1], t.value]),
    );
    expect(base.microphonePermission).toBe(ENGLISH[MIC]);
    expect(base.speechRecognitionPermission).toBe(ENGLISH[SPEECH]);
  });

  it("keeps the English base text of every other reason", () => {
    expect(pluginOptions("expo-camera").cameraPermission).toBe(ENGLISH[CAMERA]);
    expect(pluginOptions("expo-image-picker").cameraPermission).toBe(ENGLISH[CAMERA]);
    expect(pluginOptions("expo-image-picker").photosPermission).toBe(ENGLISH[PHOTOS]);
    const calendar = pluginOptions("expo-calendar");
    expect(calendar.calendarPermission).toBe(ENGLISH[CALENDAR]);
    expect(calendar.writeOnlyCalendarPermission).toBe(ENGLISH[CALENDAR_WRITE_ONLY]);
    expect(calendar.writeOnlyAccess).toBe(true);
    expect(calendar.remindersPermission).toBe(false);
    expect(pluginOptions("expo-local-authentication").faceIDPermission).toBe(ENGLISH[FACE_ID]);
    expect(pluginOptions("expo-secure-store").faceIDPermission).toBeUndefined();
    expect(expo.ios.infoPlist[NFC]).toBe(ENGLISH[NFC]);
    for (const plugin of ["expo-camera", "expo-image-picker"])
      expect(pluginOptions(plugin).microphonePermission, plugin).toBe(false);
  });

  it("keeps the Android record-audio permission", () => {
    expect(expo.android.permissions).toContain("android.permission.RECORD_AUDIO");
  });

  for (const code of OTHER_LANGUAGES) {
    it(`${code}: every reason, in its own words, naming no feature that is off`, () => {
      const block = locales[code];
      expect(Object.keys(block ?? {}), code).toEqual(["ios"]);
      expect(Object.keys(block.ios).sort(), code).toEqual([...KEYS].sort());
      for (const key of KEYS) {
        const value = block.ios[key];
        const at = `${code}.${key}`;
        expect(typeof value, at).toBe("string");
        expect(value, at).not.toBe(ENGLISH[key]);
        expect(value, at).not.toMatch(OFF_FOR_PILOT);
        expect(value.trim(), at).toBe(value);
        expect(value.length, at).toBeGreaterThan(10);
        expect(value.length, at).toBeLessThan(key === MIC || key === SPEECH ? 90 : 200);
        expect(value, at).not.toMatch(/["\\\n\r]/);
        expect(value, at).toMatch(SCRIPT[code] ?? /\p{Script=Latin}/u);
        // Beyond the product name and Face ID, a non-Latin language uses its own letters only.
        const rest = SCRIPT[code] ? value.replace(KEPT_AS_IS, "") : "";
        expect(rest, at).not.toMatch(/\p{Script=Latin}/u);
        // The product name and Face ID are kept as they are, exactly where English has them.
        expect(value.includes("Academorix"), at).toBe(ENGLISH[key].includes("Academorix"));
        expect(value.includes("Face ID"), at).toBe(ENGLISH[key].includes("Face ID"));
      }
      expect(new Set(KEYS.map((key) => block.ios[key])).size, code).toBe(KEYS.length);
    });
  }

  it("writes Arabic with the vowel marks that settle the passive verb", () => {
    for (const key of [MIC, SPEECH]) expect(locales.ar.ios[key]).toMatch(/^يُستخدَم /u);
  });
});
