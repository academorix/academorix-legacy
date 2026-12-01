export const MODELS = `tiers: [economy, standard, frontier]
claude:
  economy: { model: haiku, effort: medium }
  standard: { model: sonnet, effort: high }
  frontier: { model: opus, effort: high }
`;

export const role = (name, { tier = "standard", status = "used", description } = {}) =>
  `---\nname: ${name}\ndescription: ${description ?? `"Does ${name}: carefully."`}\nband: builder\n${tier ? `tier: ${tier}\n` : ""}tools: Read, Grep\nstatus: ${status}\n---\n\n# ${name}\n\nBody.\n`;

export const claudeAgent = (name) =>
  `---\nname: ${name}\ndescription: Hand-authored ${name}.\ntools: Read\nmodel: sonnet\n---\n\nYou are ${name}.\n`;

export const HOOKS = `hooks:
  - { script: guard.mjs, event: PreToolUse, matcher: Bash, timeout: 7 }
  - { script: late.mjs, event: PostToolUse }
  - { script: off.mjs, event: SessionStart, enabled: false, why: stale }
`;

export const SETTINGS = `$schema: https://example.test/schema.json
env: { DISABLE_TELEMETRY: "1" }
permissions:
  allow: [Bash]
  deny: ["Bash(*--no-verify*)"]
`;

export const LAUNCH = `version: "0.0.1"
configurations:
  - { name: app, runtimeExecutable: pnpm, runtimeArgs: [run, dev], port: 3000, autoPort: false }
`;

export function agentsTree(extra = {}) {
  return {
    ".agents/models.yaml": MODELS,
    ".agents/roster.yml": "version: 1\n",
    ".agents/agents/alpha.md": role("alpha"),
    ".agents/agents/beta.md": role("beta", { status: "proposed" }),
    ".agents/claude/agents/gamma.md": claudeAgent("gamma"),
    ".agents/skills/zeta/SKILL.md": "---\nname: zeta\ndescription: z\n---\n",
    ".agents/skills/eta/SKILL.md": "---\nname: eta\ndescription: e\n---\n",
    ".agents/skills/README.md": "not a skill",
    ".agents/claude/skills.yaml": "link:\n  - zeta\n",
    ".agents/claude/settings.yaml": SETTINGS,
    ".agents/hooks/hooks.yaml": HOOKS,
    ".agents/claude/launch.yaml": LAUNCH,
    ...extra,
  };
}
