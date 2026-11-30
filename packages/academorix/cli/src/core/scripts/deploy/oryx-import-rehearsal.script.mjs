#!/usr/bin/env node
// Academorix file contract:
// Purpose: writes the made-up, Oryx-shaped import files of the import rehearsal (staff, teams, athletes, guardians, opening balances) and, with --run, runs the end-to-end rehearsal test on the box.
// Boundary: made-up data only (letters-only one-word names, example.test addresses, no gender in the source shape, fixed counts); never reads, copies or names the owner's real export; writes only into the directory it is given; --run goes through lane-test, never a deployed host.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/runbooks/oryx-import-rehearsal.md
//
//   node packages/academorix/cli/bin/academorix.mjs deploy oryx-import-rehearsal --out /tmp/oryx-files [--gender-standin]
//   node packages/academorix/cli/bin/academorix.mjs deploy oryx-import-rehearsal --run > /tmp/oryx.log 2>&1      (output to a file, never a pipe)
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PLAYERS = 40;
export const FAMILIES = 28;
export const SINGLE_FAMILIES = 16;
export const TEAMS = [
  "Rehearsal U8",
  "Rehearsal U9",
  "Rehearsal U10",
  "Rehearsal U11",
  "Rehearsal U12",
  "Rehearsal U13",
];
const FIRST = [
  "Aamir",
  "Basma",
  "Cyrus",
  "Dalia",
  "Elias",
  "Farah",
  "Ghazi",
  "Hala",
  "Idris",
  "Jana",
  "Karam",
  "Laith",
  "Maya",
  "Nadim",
  "Omar",
  "Pari",
  "Qais",
  "Rima",
  "Sami",
  "Tala",
  "Umar",
  "Vera",
  "Wael",
  "Xena",
  "Yara",
  "Zaid",
  "Amal",
  "Bilal",
  "Carla",
  "Dani",
  "Emad",
  "Fadi",
  "Gada",
  "Hani",
  "Imad",
  "Jude",
  "Kian",
  "Lina",
  "Moza",
  "Nour",
];
const FAMILY = Array.from(
  { length: FAMILIES },
  (_, i) => `Fam${String.fromCharCode(97 + (i % 26))}${i < 26 ? "" : "z"}x`,
);
const GUARDIAN_FIRST = ["Rania", "Salim", "Huda", "Tamer", "Noura", "Khalid", "Lubna", "Majid"];

/** The family a player belongs to: the first 16 players alone, the other 24 as 12 sibling pairs. */
export const familyOf = (i) =>
  i < SINGLE_FAMILIES ? i : SINGLE_FAMILIES + Math.floor((i - SINGLE_FAMILIES) / 2);
export const email = (f, which) => `${FAMILY[f].toLowerCase()}.${which}@orx-rehearsal.example.test`;
const dob = (i) => `201${3 + (i % 5)}-0${1 + (i % 9)}-1${i % 9}`;

/** Staff: three coaches. */
export function staffCsv() {
  return [
    "email,name,role",
    ...[1, 2, 3].map(
      (n) => `coach${n}@orx-rehearsal.example.test,Coach${String.fromCharCode(64 + n)},coach`,
    ),
  ].join("\n");
}

/** Teams: six football teams in one branch; the season column stays empty (the active season is used). */
export function teamsCsv(branch = "Rehearsal Branch") {
  return [
    "name,branch,sport,age_group,level,capacity,season",
    ...TEAMS.map((n, i) => `${n},${branch},football,U${8 + i},development,20,`),
  ].join("\n");
}

/** Athletes with their first guardian. `genderStandIn` fills the column the Oryx data does not have. */
export function athletesCsv({ genderStandIn = false } = {}) {
  const head =
    "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_last_name,guardian_email,guardian_phone,relationship,team,jersey";
  const rows = Array.from({ length: PLAYERS }, (_, i) => {
    const f = familyOf(i);
    return [
      FIRST[i],
      FAMILY[f],
      dob(i),
      genderStandIn ? (i % 2 ? "female" : "male") : "",
      GUARDIAN_FIRST[f % GUARDIAN_FIRST.length],
      FAMILY[f],
      email(f, "first"),
      `+971 50 000 ${1000 + f}`,
      f % 2 ? "mother" : "father",
      TEAMS[i % TEAMS.length],
      "",
    ].join(",");
  });
  return [head, ...rows].join("\n");
}

/** More guardians: a second one per child (44 rows with four third guardians). Athletes are named by full name. */
export function guardiansCsv() {
  const rows = ["athlete,first_name,last_name,email,phone,relationship,primary,can_pick_up"];
  for (let i = 0; i < PLAYERS; i++)
    rows.push(
      `${FIRST[i]} ${FAMILY[familyOf(i)]},Second${i},${FAMILY[familyOf(i)]},${email(familyOf(i), "second")},,grandparent,no,yes`,
    );
  for (const f of [0, 1, 2, 3])
    rows.push(`${FIRST[f]} ${FAMILY[f]},Third${f},${FAMILY[f]},${email(f, "third")},,other,no,no`);
  return rows.join("\n");
}

/**
 * Opening balances: whole-unit strings with two decimals, one credit (minus sign) and one with too many
 * decimals (a bad row on purpose). The athlete column holds placeholders ATH-000001..: the real ids are
 * assigned by the athletes import, so on the day the column is filled from the athletes list.
 */
export function balancesCsv() {
  const ref = (n) => `ATH-${String(n).padStart(6, "0")}`;
  return [
    "athlete,amount,due_on,note",
    `${ref(1)},450.00,2026-12-01,Term 1`,
    `${ref(2)},1200.50,,`,
    `${ref(3)},-75.25,,credit`,
    `${ref(4)},10.005,,too many decimals`,
  ].join("\n");
}

export const FILES = {
  "1-staff.csv": () => staffCsv(),
  "2-teams.csv": () => teamsCsv(),
  "3-athletes.csv": (o) => athletesCsv(o),
  "4-guardians.csv": () => guardiansCsv(),
  "5-opening-balances.csv": () => balancesCsv(),
};

function main(argv) {
  const out = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : null;
  if (argv.includes("--run")) {
    const repo = resolve(fileURLToPath(import.meta.url), "../../../..");
    const r = spawnSync("lane-test", ["academorix/people", "oryx-rehearsal"], {
      cwd: repo,
      stdio: "inherit",
    });
    process.exit(r.status ?? 1);
  }
  if (!out) {
    console.error("usage: oryx-import-rehearsal.mjs --out <dir> [--gender-standin] | --run");
    process.exit(2);
  }
  const dir = resolve(out);
  mkdirSync(dir, { recursive: true });
  const options = { genderStandIn: argv.includes("--gender-standin") };
  for (const [name, make] of Object.entries(FILES))
    writeFileSync(join(dir, name), `${make(options)}\n`);
  console.log(`wrote ${Object.keys(FILES).length} made-up files into ${dir}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
