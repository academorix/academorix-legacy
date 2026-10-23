// OpenNext adapter config for Cloudflare Workers (ADR-0021 §1).
// shortcut: no KV page cache yet, so every visit renders and calls /sites/resolve (Next's fetch
// revalidate only); add the KV incremental cache like apps/web/open-next.config.ts once the
// Worker has real traffic.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig();
