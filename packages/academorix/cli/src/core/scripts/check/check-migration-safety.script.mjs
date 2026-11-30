#!/usr/bin/env node
// Migration safety check (advisory): reads every migration file added or changed against a base ref and prints
// one line per risky statement, so a reviewer sees what a rollout will do to tables that already hold data.
//
//   node packages/academorix/cli/bin/academorix.mjs check migration-safety [--base <ref>] [--files <a.sql> ...] [--quiet]
//   pnpm academorix check migration-safety                         (default base: origin/main)
//
// Statements reported (WARN unless noted):
//   DROP TABLE, DROP COLUMN, RENAME, TRUNCATE, DROP SCHEMA   BLOCK: exit 1 unless the line above is `-- migration-safety: allow <reason>`
//   ALTER COLUMN ... TYPE                       the column is rewritten under an exclusive lock
//   ADD COLUMN ... NOT NULL without DEFAULT     fails on a table that already holds rows
//   UPDATE / DELETE on an existing table        a data rewrite (the note says when it sets app.bypass_rls)
//   ADD CONSTRAINT / CHECK on an existing table every row is validated under a lock (NOT VALID is noted)
//   CREATE INDEX without CONCURRENTLY on an existing table   blocks writes while it builds
//   ALTER COLUMN ... DROP NOT NULL              old code may assume the value is there
//   CREATE TRIGGER / INSERT ... SELECT on an existing table   a trigger fires on every row change; a bulk copy
//   DROP POLICY                                  row-level security is looser until a replacement is created
// "Existing table": not created by this file or by an earlier changed file of the same migrations folder.
// Exit 0 always (advisory), except an un-allowed BLOCK statement. Not wired into CI yet.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ALLOW = /^--\s*migration-safety:\s*allow\s+(\S.*)$/i;

/** Statements of a SQL text: comments removed, `;` split outside quotes and $$ blocks, with start lines. */
export function statements(sql) {
  const out = [];
  const lines = sql.split("\n");
  let cur = "";
  let start = 0;
  let line = 1;
  let i = 0;
  const flush = () => {
    const text = cur.replace(/\s+/g, " ").trim();
    if (text) out.push({ text, line: start || line });
    cur = "";
    start = 0;
  };
  while (i < sql.length) {
    const ch = sql[i];
    const two = sql.slice(i, i + 2);
    if (two === "--") {
      while (i < sql.length && sql[i] !== "\n") i++;
      continue;
    }
    if (two === "/*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end < 0 ? sql.length : end + 2;
      line += (sql.slice(i, stop).match(/\n/g) ?? []).length;
      i = stop;
      continue;
    }
    if (ch === "\n") line++;
    if (!start && !/\s/.test(ch)) start = line;
    if (ch === "'") {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1;
      const chunk = sql.slice(i, j + 1);
      line += (chunk.match(/\n/g) ?? []).length;
      cur += chunk;
      i = j + 1;
      continue;
    }
    const dollar = /^\$[A-Za-z_]*\$/.exec(sql.slice(i, i + 40));
    if (dollar) {
      const end = sql.indexOf(dollar[0], i + dollar[0].length);
      const stop = end < 0 ? sql.length : end + dollar[0].length;
      const chunk = sql.slice(i, stop);
      line += (chunk.match(/\n/g) ?? []).length;
      cur += chunk;
      i = stop;
      continue;
    }
    if (ch === ";") {
      flush();
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  flush();
  // The allow comment must sit on the line directly above the statement.
  return out.map((s) => {
    const above = lines[s.line - 2]?.trim() ?? "";
    const m = ALLOW.exec(above);
    return { ...s, allow: m ? m[1].trim() : null };
  });
}

const NAME = String.raw`(?:"[^"]+"|[A-Za-z_][\w.]*)`;
const unq = (n) => n.replace(/"/g, "").split(".").pop();

/** Tables a file creates (`CREATE TABLE [IF NOT EXISTS] name`). */
export function createdTables(sql) {
  const t = new Set();
  for (const s of statements(sql)) {
    const m = new RegExp(
      String.raw`^CREATE (?:UNLOGGED )?TABLE (?:IF NOT EXISTS )?(${NAME})`,
      "i",
    ).exec(s.text);
    if (m) t.add(unq(m[1]).toLowerCase());
  }
  return t;
}

/** ADD COLUMN clauses of an ALTER TABLE statement. */
function addColumnClauses(text) {
  const clauses = [];
  let depth = 0;
  let cur = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      clauses.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  clauses.push(cur.trim());
  return clauses.filter(
    (c) => /\bADD (?:COLUMN )?(?:IF NOT EXISTS )?\S+ \S/i.test(c) && /\bADD COLUMN\b/i.test(c),
  );
}

/** A `DO $$ ... $$` block is one statement to the splitter: read the statements inside it instead. */
function expandDo(list) {
  return list.flatMap((s) => {
    const m = /^DO\b[^$]*(\$[A-Za-z_]*\$)([\s\S]*)\1\s*$/i.exec(s.text);
    if (!m) return [s];
    return statements(m[2])
      .map((inner) => ({
        ...inner,
        text: inner.text
          .replace(
            /^(?:DECLARE[\s\S]*?BEGIN\s+|BEGIN\s+|IF\b[\s\S]*?\bTHEN\s+|EXCEPTION\s+WHEN\s+\S+\s+THEN\s+)+/i,
            "",
          )
          .trim(),
        line: s.line,
        allow: s.allow,
      }))
      .filter((inner) => inner.text && !/^END\b/i.test(inner.text));
  });
}

/**
 * The findings of one file. `known` = tables created earlier in the same folder (the "chain"); the tables this
 * file creates are added as it is read. Each finding: { file, line, level: "BLOCK" | "WARN", rule, note, allow }.
 */
export function analyse(sql, file, known = new Set()) {
  const out = [];
  const tables = new Set(known);
  const bypass = /app\.bypass_rls/i.test(sql);
  const add = (s, level, rule, note) =>
    out.push({ file, line: s.line, level, rule, note, allow: s.allow });
  for (const s of expandDo(statements(sql))) {
    const t = s.text;
    const ct = new RegExp(
      String.raw`^CREATE (?:UNLOGGED )?TABLE (?:IF NOT EXISTS )?(${NAME})`,
      "i",
    ).exec(t);
    if (ct) {
      tables.add(unq(ct[1]).toLowerCase());
      continue;
    }
    const existing = (name) => !tables.has(unq(name).toLowerCase());
    let m;
    if ((m = new RegExp(String.raw`^DROP TABLE (?:IF EXISTS )?(${NAME})`, "i").exec(t)))
      add(s, "BLOCK", "drop-table", `drops table ${unq(m[1])}`);
    if ((m = new RegExp(String.raw`^TRUNCATE (?:TABLE )?(?:ONLY )?(${NAME})`, "i").exec(t)))
      add(s, "BLOCK", "truncate", `empties table ${unq(m[1])}`);
    if ((m = new RegExp(String.raw`^DROP SCHEMA (?:IF EXISTS )?(${NAME})`, "i").exec(t)))
      add(s, "BLOCK", "drop-schema", `drops schema ${unq(m[1])} and everything in it`);
    if (
      (m = new RegExp(String.raw`^DROP POLICY (?:IF EXISTS )?(${NAME}) ON (${NAME})`, "i").exec(t))
    )
      add(
        s,
        "WARN",
        "drop-policy",
        `drops the row-level security policy ${unq(m[1])} on ${unq(m[2])}: no replacement, no protection`,
      );
    const alter = new RegExp(String.raw`^ALTER TABLE (?:ONLY )?(?:IF EXISTS )?(${NAME})`, "i").exec(
      t,
    );
    if (alter) {
      const tbl = unq(alter[1]);
      const isNew = !existing(tbl);
      if (/\bDROP COLUMN\b/i.test(t)) add(s, "BLOCK", "drop-column", `drops a column of ${tbl}`);
      if (/\bRENAME\b/i.test(t))
        add(
          s,
          "BLOCK",
          "rename",
          `renames on ${tbl} (old code and old rows still use the old name)`,
        );
      if (/\bALTER (?:COLUMN )?\S+ (?:SET DATA )?TYPE\b/i.test(t))
        add(
          s,
          "WARN",
          "alter-column-type",
          `changes a column type on ${tbl}: rewrites the table under an exclusive lock`,
        );
      if (!isNew)
        for (const c of addColumnClauses(t))
          if (/\bNOT NULL\b/i.test(c) && !/\bDEFAULT\b/i.test(c))
            add(
              s,
              "WARN",
              "add-column-not-null",
              `adds a NOT NULL column without DEFAULT to ${tbl}: fails when it holds rows`,
            );
      if (/\bDROP NOT NULL\b/i.test(t))
        add(
          s,
          "WARN",
          "drop-not-null",
          `${tbl}: a column may now be NULL; old code may assume it is set`,
        );
      if (!isNew && /\bADD (?:CONSTRAINT\b|CHECK\b|UNIQUE\b|FOREIGN KEY\b|PRIMARY KEY\b)/i.test(t))
        add(
          s,
          "WARN",
          "add-constraint",
          /\bNOT VALID\b/i.test(t)
            ? `adds a constraint NOT VALID to ${tbl} (validate later)`
            : `adds a constraint to ${tbl}: every row is validated under a lock`,
        );
      continue;
    }
    if (
      (m = new RegExp(
        String.raw`^ALTER (?:INDEX|SEQUENCE|VIEW|TYPE) (?:IF EXISTS )?${NAME} RENAME\b`,
        "i",
      ).exec(t))
    )
      add(s, "BLOCK", "rename", "renames an object");
    if ((m = new RegExp(String.raw`^UPDATE (?:ONLY )?(${NAME})`, "i").exec(t)) && existing(m[1]))
      add(
        s,
        "WARN",
        "update",
        `rewrites rows of ${unq(m[1])}${bypass ? " (the file sets app.bypass_rls)" : ""}`,
      );
    if (
      (m = new RegExp(String.raw`^DELETE FROM (?:ONLY )?(${NAME})`, "i").exec(t)) &&
      existing(m[1])
    )
      add(
        s,
        "WARN",
        "delete",
        `deletes rows of ${unq(m[1])}${bypass ? " (the file sets app.bypass_rls)" : ""}`,
      );
    if (
      (m = new RegExp(
        String.raw`^CREATE (?:OR REPLACE )?(?:CONSTRAINT )?TRIGGER ${NAME}[\s\S]*? ON (${NAME})`,
        "i",
      ).exec(t)) &&
      existing(m[1])
    )
      add(
        s,
        "WARN",
        "create-trigger",
        `creates a trigger on ${unq(m[1])}: it runs on every row change from now on`,
      );
    if (
      (m = new RegExp(String.raw`^INSERT INTO (${NAME})`, "i").exec(t)) &&
      /\bSELECT\b/i.test(t) &&
      existing(m[1])
    )
      add(
        s,
        "WARN",
        "insert-select",
        `copies rows into ${unq(m[1])} with INSERT ... SELECT (time grows with the source)${bypass ? " (the file sets app.bypass_rls)" : ""}`,
      );
    if (
      (m = new RegExp(
        String.raw`^CREATE (?:UNIQUE )?INDEX (?!CONCURRENTLY\b)(?:IF NOT EXISTS )?${NAME} ON (?:ONLY )?(${NAME})`,
        "i",
      ).exec(t)) &&
      existing(m[1])
    )
      add(
        s,
        "WARN",
        "create-index",
        `builds an index on ${unq(m[1])} without CONCURRENTLY: blocks writes meanwhile`,
      );
  }
  return out;
}

/** Migration files added or changed since `base` (paths relative to the repository root). */
export function changedMigrations(base, root) {
  const out = execFileSync(
    "git",
    ["diff", "--name-status", "--diff-filter=AMR", "-M", base, "HEAD", "--", "*/migrations/*.sql"],
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  return out
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("\t").at(-1))
    .filter((f) => /\/migrations\/\d+_[^/]+\.up\.sql$/.test(f));
}

const numberOf = (f) => Number(/^(\d+)_/.exec(basename(f))?.[1] ?? 0);

/** Analyse files in folder / number order, so a table created by an earlier file of the chain is not "existing". */
export function analyseFiles(files, read) {
  const byFolder = new Map();
  for (const f of files) byFolder.set(dirname(f), [...(byFolder.get(dirname(f)) ?? []), f]);
  const findings = [];
  for (const [, list] of [...byFolder].sort(([a], [b]) => a.localeCompare(b))) {
    const known = new Set();
    for (const f of list.sort((a, b) => numberOf(a) - numberOf(b))) {
      const sql = read(f);
      findings.push(...analyse(sql, f, known));
      for (const t of createdTables(sql)) known.add(t);
    }
  }
  return findings;
}

/** The report lines and the exit code for a list of findings. */
export function report(findings) {
  const lines = [];
  let blocked = 0;
  for (const f of findings) {
    const allowed = f.level === "BLOCK" && f.allow;
    const tag = f.level === "BLOCK" ? (allowed ? "ALLOWED" : "BLOCK") : "WARN";
    if (f.level === "BLOCK" && !allowed) blocked++;
    lines.push(
      `${tag} ${f.file}:${f.line} ${f.rule}: ${f.note}${allowed ? ` (allowed: ${f.allow})` : ""}`,
    );
  }
  return { lines, code: blocked ? 1 : 0, blocked };
}

function main(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const args = argv.slice(2);
  const base = args.includes("--base") ? args[args.indexOf("--base") + 1] : "origin/main";
  const quiet = args.includes("--quiet");
  let files;
  if (args.includes("--files")) {
    files = args.slice(args.indexOf("--files") + 1).filter((a) => !a.startsWith("--"));
  } else {
    try {
      files = changedMigrations(base, root);
    } catch (e) {
      console.error(
        `check-migration-safety: cannot diff against ${base}: ${e.message.split("\n")[0]}`,
      );
      return 2;
    }
  }
  const read = (f) => readFileSync(existsSync(f) ? f : join(root, f), "utf8");
  const { lines, code, blocked } = report(analyseFiles(files, read));
  for (const l of lines) console.log(l);
  if (!quiet) {
    let from = "";
    if (!args.includes("--files"))
      try {
        const sha = execFileSync("git", ["rev-parse", "--short", base], {
          cwd: root,
          encoding: "utf8",
        }).trim();
        from = `against ${base} (${sha}): `;
      } catch {
        // an unknown ref already failed in the diff above
      }
    console.log(
      `check-migration-safety: ${from}${files.length} migration file(s), ${lines.length} risky statement(s), ${blocked} blocked`,
    );
  }
  return code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv));
