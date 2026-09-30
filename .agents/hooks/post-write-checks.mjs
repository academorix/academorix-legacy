#!/usr/bin/env node
// PostToolUse (Write|Edit|MultiEdit): auto-format the touched file and remind about Encore/tenancy conventions.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readStdin, context } from "./_io.mjs";

const input = await readStdin();
const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const file = String(input.tool_input?.file_path ?? "");
if (!file || !existsSync(file)) process.exit(0);

const notes = [];
const run = (bin, args) => {
  try {
    execFileSync(bin, args, { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

if (
  /\.(ts|tsx|js|mjs|cjs|json|jsonc|md|yaml|yml|css)$/.test(file) &&
  !/\/(encore\.gen|node_modules|dist)\//.test(file)
) {
  const oxfmt = `${root}/node_modules/.bin/oxfmt`;
  if (existsSync(oxfmt)) run(oxfmt, ["--write", file]);
}

if (/services\/backend\/.*\.ts$/.test(file) && !file.endsWith(".test.ts")) {
  const src = readFileSync(file, "utf8");
  const rel = file.slice(root.length + 1);
  if (
    /\bapi(?:\.raw)?\(\s*\{[^}]*expose:\s*true/.test(src) &&
    !/auth:\s*true/.test(src) &&
    !/\/(health|public|webhooks?)\//i.test(rel) &&
    !/\bexpose:\s*true[^}]*auth:\s*false/.test(src)
  ) {
    notes.push(
      `${rel} exposes an endpoint without \`auth: true\`. Public endpoints are the exception — say so explicitly with a comment, or add auth (see .claude/rules/http-conventions.md).`,
    );
  }
  if (
    /\b(new\s+SQLDatabase|drizzle\()/.test(src) &&
    !rel.endsWith("encore.service.ts") &&
    !rel.endsWith("/db.ts")
  ) {
    notes.push(
      `${rel} declares a database outside db.ts. One SQLDatabase per service, declared once in <service>/db.ts (encore-database skill).`,
    );
  }
  if (
    /\b(orm|db)\.(select|insert|update|delete)\(/.test(src) &&
    !/with(Tenant|Scope)\(/.test(src) &&
    /services\/backend\/(academorix|os\/(staff|attributes|files|notifications))\//.test(rel)
  ) {
    notes.push(
      `${rel} queries a tenant-owned table without withTenant()/withScope(). RLS is the safety net, not the mechanism (.claude/rules/tenancy.md).`,
    );
  }
  if (/services\/backend\/os\//.test(rel) && /from\s+["'][^"']*academorix/.test(src)) {
    notes.push(
      `${rel} is platform code importing academorix — forbidden by the dependency rule (§1.2). CI (oxlint no-restricted-imports) will fail.`,
    );
  }
  if (
    /\.(up)\.sql$/.test(rel) &&
    /CREATE TABLE/i.test(src) &&
    /tenant_id/i.test(src) &&
    !/ROW LEVEL SECURITY/i.test(src)
  ) {
    notes.push(
      `${rel} creates a tenant-owned table without ENABLE/FORCE ROW LEVEL SECURITY. Use scopedTable() codegen or the RLS migration template.`,
    );
  }
}
if (file.endsWith(".up.sql")) {
  const src = readFileSync(file, "utf8");
  if (
    /tenant_id/i.test(src) &&
    /CREATE TABLE/i.test(src) &&
    !/FORCE ROW LEVEL SECURITY/i.test(src)
  ) {
    notes.push(
      `${file.slice(root.length + 1)}: tenant-owned table without FORCE ROW LEVEL SECURITY — the Encore role owns the table and bypasses RLS otherwise (plan §4.3).`,
    );
  }
}
if (notes.length) context("PostToolUse", "[FIGENTRA CHECKS]\n- " + notes.join("\n- "));
process.exit(0);
