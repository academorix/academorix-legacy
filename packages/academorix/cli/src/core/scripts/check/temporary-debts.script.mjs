// Temporary, dated allowances for checks the 16 Nov merge left red (owner approved, 17 Nov 2026).
//
// Each entry in temporary-debts.json names its owning lane, the reason, the date to restore by, the old
// value (what the check enforced before) and what it allows until then. A check asks `activeDebt(id)`:
//   - an entry that is incomplete or malformed THROWS, so the check fails (the note is mandatory);
//   - an entry past its `restoreBy` date is ignored (null): the check enforces its old value again;
//   - no entry: null, the strict check.
// Extending a debt means changing `restoreBy` in a reviewed change. The same shape as the bundle budgets'
// `temporary` block (console-bundle-budget.json).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEBTS_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../config/check/temporary-debts.json",
);

/** Today as YYYY-MM-DD (UTC). */
export const isoToday = () => new Date().toISOString().slice(0, 10);

const isDate = (s) => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
};

/** Throws unless the entry has an owner, a reason, a real restore-by date, a note, the old value and the allowance. */
export function validateDebt(id, d) {
  const bad = (why) => {
    throw new Error(`temporary debt "${id}": ${why}`);
  };
  if (!d || typeof d !== "object") bad("not an object");
  if (typeof d.owner !== "string" || d.owner.trim().length < 3) bad("no owning lane (owner)");
  if (typeof d.reason !== "string" || d.reason.trim().length < 10) bad("no reason");
  if (!isDate(d.restoreBy)) bad("restoreBy is not a YYYY-MM-DD date");
  if (typeof d.note !== "string" || d.note.trim().length < 40) bad("no dated note");
  if (!d.note.includes(d.owner)) bad("the note does not name the owner");
  if (!d.note.includes(d.restoreBy)) bad("the note does not say the restore-by date");
  if (d.old === undefined) bad("the old value is not recorded (it could not be restored)");
  if (d.allow === undefined) bad("nothing is allowed");
  return d;
}

/** The entry for `id` while it is valid and not past its date; null otherwise (strict check). */
export function activeDebt(id, { today = isoToday(), file = DEBTS_FILE } = {}) {
  const all = JSON.parse(readFileSync(file, "utf8"));
  const d = all[id];
  if (d === undefined) return null;
  validateDebt(id, d);
  return today > d.restoreBy ? null : d;
}

/** Every entry, validated (for the repository's own test). */
export function allDebts(file = DEBTS_FILE) {
  const all = JSON.parse(readFileSync(file, "utf8"));
  for (const [id, d] of Object.entries(all)) validateDebt(id, d);
  return all;
}

const DAY_MS = 86_400_000;

/** One row per entry, soonest restore-by first: days left (negative once past), the old value and the allowance. */
export function debtReport({ today = isoToday(), file = DEBTS_FILE } = {}) {
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  return Object.entries(allDebts(file))
    .map(([id, d]) => ({
      id,
      owner: d.owner,
      restoreBy: d.restoreBy,
      daysLeft: Math.round((Date.parse(`${d.restoreBy}T00:00:00Z`) - todayMs) / DAY_MS),
      old: d.old,
      allow: d.allow,
    }))
    .sort((a, b) => a.restoreBy.localeCompare(b.restoreBy) || a.id.localeCompare(b.id));
}

// `node packages/academorix/cli/bin/academorix.mjs check debts --report`: what is allowed, until when, and what it goes back to.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv.includes("--report")) {
    console.error("usage: temporary-debts.mjs --report");
    process.exit(2);
  }
  const rows = debtReport();
  for (const r of rows) {
    const when = r.daysLeft < 0 ? `${-r.daysLeft} days PAST` : `${r.daysLeft} days left`;
    console.log(
      `${r.id} (${r.owner}): restore by ${r.restoreBy}, ${when}; old ${JSON.stringify(r.old)}, allowed ${JSON.stringify(r.allow)}`,
    );
  }
  console.log(`${rows.length} temporary debt(s)`);
}
