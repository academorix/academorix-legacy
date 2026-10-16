/**
 * Figentra file contract:
 * Purpose: Remotion entry point — registers the root; nothing else belongs here.
 * Scope: apps/reels.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { registerRoot } from "remotion";
import { RemotionRoot } from "./Root";

registerRoot(RemotionRoot);
