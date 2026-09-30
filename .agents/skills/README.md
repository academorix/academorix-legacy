# Skills — canonical store

`.agents/skills/` is the tool-neutral, canonical location (the `skills` CLI convention). `.claude/skills/*`
are symlinks into it; other agents (Cursor, Codex) symlink the same way. **The tree is flat on purpose** —
the skills spec discovers one `SKILL.md` per top-level folder — so categories live here, not in folders.

Manage with the CLI, never by editing in place: `npx skills add <owner/repo> -s <skill> -y` ·
`npx skills update` · `npx skills remove <skill>`. `skills-lock.json` pins sources.

**Skills vs MCP.** A skill teaches *how* (patterns, gotchas, decision order); an MCP server gives *live data*
(component list, docs for the installed version, a running app). Both are needed: `heroui-react` teaches
composition, the `heroui-pro` MCP tells you which components exist today. Skills that duplicate a plugin
already loaded user-level (HeroUI Pro, Figma) are intentionally not re-installed here.

## Backend — Encore.ts
`encore-getting-started` · `encore-architecture` · `encore-service` · `encore-api` · `encore-auth` · `encore-database` ·
`encore-pubsub` · `encore-cron` · `encore-bucket` · `encore-cache` · `encore-secret` · `encore-logging` · `encore-webhook` ·
`encore-frontend` · `encore-testing` · `encore-code-review` · `encore-migrate`

## Data & tenancy
`drizzle-orm-patterns` · `multi-tenant-safety-checker` · `zod`

## Payments
`stripe-best-practices` · `stripe-projects`

## Monorepo & release
`pnpm` · `turborepo` · `changesets` · `lefthook` · `commitlint` · `vite` · `vitest` · `gitlab-ci-patterns` · `gitlab-mcp-skill` ·
`multi-stage-dockerfile`

## Web UI (React 19 + HeroUI v3 + Tailwind v4 + Astro)
`heroui-react` · `vercel-react-best-practices` · `vercel-composition-patterns` · `tanstack-query` · `react-hook-form` ·
`tailwind-4-docs` · `astro` · `frontend-design` · `better-ui` · `better-typography` · `ui-ux-pro-max` · `design-review` ·
`accessibility` · `core-web-vitals` · `performance` · `mobile-native`

## Motion
`animate` · `animation-vocabulary` · `improve-animations` · `review-animations` · `apple-design` · `animate-expo` · `expo-animation`

## Mobile (Expo + HeroUI Native + Uniwind)
`heroui-native` · `uniwind` · `vercel-react-native-skills` · `react-native-best-practices` · `expo-project-structure` ·
`expo-router` · `expo-design-system` · `expo-data-fetching` · `expo-dev-client` · `expo-upgrade` · `eas-app-stores` ·
`eas-update` · `eas-workflows`

## Testing & review
`tdd` · `code-review` · `security-review` · `playwright-best-practices` · `playwright-cli`

## Cloud & ops
`wrangler` · `aws-iam` · `aws-observability` · `resend`

## Process
`documentation-and-adrs` · `find-skills`

## Figentra (our own, category-prefixed — ported from the Laravel-era skills and rewritten for Encore)
`security-tenancy-isolation-test` · `security-iam-model` · `domain-billing-payments` · `domain-scheduling-attendance` · `domain-design` · `docs-adr` · `db-schema-comments` · `ai-mcp-tools`

Naming rule (CHECKLIST D9): third-party skills keep their upstream names (so `npx skills update` works); ours carry a category prefix
`backend-` · `frontend-` · `mobile-` · `devops-` · `security-` · `db-` · `ai-` · `domain-` · `testing-` · `docs-`.
