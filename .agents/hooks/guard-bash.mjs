#!/usr/bin/env node
/**
 * PreToolUse (Bash): refuse commands that destroy history, print secrets, or bypass the release process.
 * Patterns are scoped to the *operand* of the command, not to a bare keyword.
 */
import { readStdin, deny } from "./_io.mjs";

const input = await readStdin();
const raw = String(input.tool_input?.command ?? "");
const event = "PreToolUse";

/**
 * Heredoc bodies are file content, not commands: `cat > rules.md <<'EOF' … EOF` must not trip a rule
 * because the prose mentions a forbidden command. Strip every heredoc body before matching.
 */
const cmd = raw.replace(
  /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g,
  "<<HEREDOC_BODY_STRIPPED",
);

/** `git` followed by any global options before the subcommand. */
const GIT = String.raw`\bgit\s+(?:(?:-[Cc]\s+\S+|--(?:git-dir|work-tree|namespace)(?:=\S+|\s+\S+)|--no-pager|--literal-pathspecs)\s+)*`;

const rules = [
  {
    rx: /\bencore\s+secret\s+(set|get|list\s+--values?)\b/,
    why: 'Secrets guard: `encore secret set/get` are a human\'s to run. Declare the secret with `secret("NAME")` in code and name it in your report; a human sets the value per environment.',
  },
  {
    rx: /\bwrangler\s+secret\s+(put|bulk)\b/,
    why: "Secrets guard: `wrangler secret put/bulk` are a human's to run, same as `encore secret set`. Declare the secret and name it in your report; a human sets the value per environment.",
  },
  {
    rx: /(?:^|[|;&\s])(cat|less|more|head|tail|bat|sed|awk|grep)\b[^|;&\n]*\s(?:\.\/)?\.env(?:\s|$)/m,
    why: "Secrets guard: .env holds live tokens and is never read into the transcript. To learn which keys exist, run `node packages/academorix/cli/bin/academorix.mjs secrets doctor` (names only) or read .env.example.",
  },
  {
    rx: /(?:^|[|;&\s])(cat|less|more|head|tail|bat|sed|awk|grep)\b[^|;&\n]*\s(?:\.\/)?\.dev\.vars(?:\s|$)/m,
    why: "Secrets guard: .dev.vars (Wrangler's local secret file) holds live tokens and is never read into the transcript, same as .env.",
  },
  {
    rx: /\bprintenv\b|\benv\s*$|\benv\s*\|/,
    why: "Printing the whole environment can leak injected tokens into the transcript. Echo the single variable you need, without its value if it is a secret.",
  },
  {
    rx: new RegExp(GIT + String.raw`clean\b`),
    why: "`git clean` removes untracked and ignored files silently. Remove specific paths deliberately instead.",
  },
  {
    rx: new RegExp(
      GIT +
        String.raw`reset\s+--hard\b|` +
        GIT +
        String.raw`(checkout|restore)\s+[^|;&]*\s--\s+\.\s*$`,
    ),
    why: "This discards uncommitted work across the whole tree. Name the specific paths, or commit first.",
  },
  {
    // Recursive rm of the filesystem root, the home folder, the working folder or its parent, or a bare `*`.
    // Named paths (`rm -rf node_modules`, `rm -rf /tmp/x`) are allowed, as in the permission deny list.
    rx: /\brm\s+(?=[^|;&]*-[a-zA-Z]*[rR])(?:-\S+\s+)*(?:\/|~\/?|\$HOME\/?|"\$HOME"\/?|\.\/?|\.\.\/?|\*|\/\*)(?=\s|$)/,
    why: "Recursive rm of the root, the home folder, the working folder or a bare `*` is never right. Name the folder you mean.",
  },
  {
    rx: new RegExp(GIT + String.raw`push\s+[^|;&]*--force(?!-with-lease)`),
    why: "Force-push rewrites shared history. Use --force-with-lease, and only on your own branch.",
  },
  {
    rx: new RegExp(GIT + String.raw`tag\s+(-a\s+)?\S+@\d`),
    why: "Release tags (`<package>@x.y.z`) are created by CI from a merged version MR (tools/scripts/tag-released-packages.mjs), never by hand.",
  },
  {
    rx: /\bDROP\s+(DATABASE|SCHEMA)\b/i,
    why: "Dropping a database is a human decision. Use `encore db reset <service>` for a local reset.",
  },
  {
    rx: /\bdrizzle-kit\s+(push|migrate)\b/,
    why: "Encore applies migrations when the app runs. Use `drizzle-kit generate` to produce the SQL, then `encore run`; never push directly to a database.",
  },
  {
    rx: /\bchangeset\s+version\b/,
    why: "`changeset version` runs in CI (release:version-mr). Locally, add a changeset with `pnpm academorix release changeset`; the version bump is the MR's job.",
  },
];

for (const rule of rules) {
  if (rule.rx.test(cmd)) deny(event, `${rule.why}\nBlocked command: ${raw.slice(0, 200)}`);
}
process.exit(0);
