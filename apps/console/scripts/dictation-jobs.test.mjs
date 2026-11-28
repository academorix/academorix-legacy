#!/usr/bin/env node
/*
 * The dictation pack download as a client-only background job: where its entry shows (the jobs
 * surfaces), that it reads the one SpeechPacks the microphone reads, that only a failure toasts
 * (with Retry), that no server job or API call is involved, and its words in all 15 catalogues.
 * The entry's state rules are tested in composer-model.test.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const src = (p) => read(`../src/components/${p}`);
const LOCALES = [
  "en",
  "ar",
  "bn",
  "de",
  "es",
  "fa",
  "fil",
  "fr",
  "hi",
  "ml",
  "pt-BR",
  "ru",
  "tr",
  "ur",
  "zh-Hans",
];
const locale = (l) => JSON.parse(read(`../../../packages/figentra/i18n/locales/${l}.json`));

const jobs = src("dashboard/assistant/dictation-jobs.tsx");
const voice = src("dashboard/assistant/composer-voice.tsx");

test("the entry shows on the existing jobs surfaces, not a new tray", () => {
  const activity = src("platform/activity/activity-panel.tsx");
  // Activity's Jobs tab (the new shell) lists it and counts it while it runs.
  assert.match(activity, /<DictationJobsSection \/>/);
  assert.match(activity, /useDictationJobsRunning\(\)/);
  // The jobs tab isn't empty while the device has its own work.
  assert.match(activity, /empty=\{sections\.length === 0 && local === 0\}/);
  // The bell's inbox (the old shell) lists it under the running jobs, and its dot shows it.
  const bell = src("dashboard/notifications/bell.tsx");
  assert.match(bell, /<RunningJobs jobs=\{jobs\} \/>\s*<DictationJobsSection /);
  assert.match(bell, /useDictationJobsRunning\(\)/);
});

test("one source of truth: the mic, the panel and the entry share the page's SpeechPacks", () => {
  assert.match(voice, /const packs = sharedSpeechPacks\(\);/);
  assert.doesNotMatch(voice, /new SpeechPacks\(/);
  assert.match(jobs, /export function sharedSpeechPacks\(\)/);
  assert.match(jobs, /useSyncExternalStore\(\s*packs\.subscribe,\s*\(\) => packs\.jobs\(\)/);
});

test("client-only: no server job, no API call", () => {
  assert.doesNotMatch(jobs, /@academorix\/api/);
  assert.doesNotMatch(jobs, /\bfetch\(/);
  assert.doesNotMatch(jobs, /useBackgroundJobs|useRetryBackgroundJob|useDiscardBackgroundJob/);
});

test("only a failure toasts, with Retry that re-runs the install", () => {
  // The press no longer toasts a success; "Dictation ready" is the entry's.
  assert.doesNotMatch(voice, /notify\.success/);
  assert.equal(jobs.match(/notify\.\w+\(/g)?.join(), "notify.danger(");
  assert.match(jobs, /packs\.onFailure\(/);
  assert.match(jobs, /onPress: \(\) => void packs\.retry\(tag\)/);
  // Mounted once with the assistant's provider, so both shells hear a failure.
  const provider = src("dashboard/assistant/assistant-context.tsx");
  assert.match(provider, /<DictationJobToasts \/>/);
});

test("the entry: a real percent or an indeterminate bar, Retry on failure, hide keeps downloading", () => {
  assert.match(jobs, /isIndeterminate=\{percent === null\}/);
  assert.match(jobs, /const percent = dictationPercent\(job\);/);
  assert.match(jobs, /onPress=\{\(\) => void packs\.retry\(job\.tag\)\}/);
  assert.match(jobs, /onPress=\{\(\) => packs\.dismiss\(job\.tag\)\}/);
  // Every button is named; the state is in words (a chip with its word), never colour alone.
  assert.match(jobs, /aria-label=\{t\("console\.assistant\.dictation\.job\.retryLabel"/);
  assert.match(jobs, /aria-label=\{t\("console\.assistant\.dictation\.job\.hideLabel"/);
  assert.match(jobs, /<LifecycleChip label=\{word\[job\.state\]\}/);
  assert.match(jobs, /aria-label=\{title\}/);
});

test("every dictation job word is in all 15 catalogues, with the same placeholders", () => {
  const en = locale("en");
  const keys = Object.keys(en).filter((k) => k.startsWith("console.assistant.dictation.job."));
  assert.equal(keys.length, 17);
  // Every key the entry and the toast use exists.
  for (const [, k] of jobs.matchAll(/t\("(console\.assistant\.dictation\.[\w.]+)"/g))
    assert.ok(en[k], `en misses ${k}`);
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const name of LOCALES) {
    const l = locale(name);
    for (const k of keys) {
      assert.ok(l[k]?.trim(), `${name} misses ${k}`);
      assert.deepEqual(holes(l[k]), holes(en[k]), `${name} ${k} placeholders`);
    }
  }
});
