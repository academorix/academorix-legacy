#!/usr/bin/env node
// Academorix file contract:
// Purpose: the `academorix` executable; hands argv to the command runner and exits with its code.
// Boundary: no logic here, everything lives in src/core and src/commands.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { main } from "../src/index.mjs";

process.exitCode = await main(process.argv.slice(2));
