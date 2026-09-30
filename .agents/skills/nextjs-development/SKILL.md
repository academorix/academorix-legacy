# Figentra Template Development Skill

## Purpose
This skill defines the minimum engineering contract for the generated runtime family.

## Required behavior
Preserve the generated project identity, runtime boundary, `@/*` TypeScript alias policy, health and error contracts, tests, and documented deployment path. Keep secrets out of source control and run the declared lint, format, typecheck, test, and build commands before release.

## Approved changes
Add runtime-specific behavior through explicit adapters and update the template manifest and acceptance checks when changing the generated contract.
