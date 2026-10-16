/**
 * Figentra file contract:
 * Purpose: Remotion CLI defaults for `remotion studio` / `remotion still` in apps/reels; render scripts set their own options.
 * Scope: apps/reels.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { Config } from "@remotion/cli/config";

Config.setEntryPoint("src/index.ts");
Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
