// OpenNext adapter config for Cloudflare Workers (STATUS.md §6). Not deployed yet.
//
// No incremental cache override on purpose: an R2- or KV-backed ISR cache needs a bucket or
// namespace a human creates first. Until then pages render per request and Sanity edits show
// up immediately. Revisit when the revalidate webhook lands.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({});
