# Bedrock Mantle contract fixtures

These files feed `../../mantle-contract.test.ts` (AI-D12, ACA-1395). Since 26 Nov 2026 the engine runs Z.ai GLM-5 through `@ai-sdk/amazon-bedrock/mantle`: the OpenAI-compatible Chat Completions API on `bedrock-mantle.<region>.api.aws`, not Converse. Each file is one Mantle answer (an HTTP status, headers, a JSON body or a stream of `data:` events, or a network fault). The test runs the REAL adapter, through the engine's own `providerEngine` and, for the assistant's step path, `doStream`, over a `fetch` fake that replays the file, and asserts what the engine returns.

The Claude API and Converse fixtures (`anthropic/`, `bedrock/`) and their test (`adapter-contract.test.ts`) sit on the ai-day1 branch. This folder adds only the Mantle path.

## They are hand-written, not recorded

**No file here is a recording of a real provider answer.** Each carries a `source` line that says so. They follow the Bedrock Mantle documentation (OpenAI-compatible Chat Completions) and the fetch behaviour of Node.

- The shapes were checked against the AI SDK version in the repository (the response and chunk schemas the Mantle adapter validates), so they prove the adapter reads the documented format correctly.
- They do NOT prove that Mantle really answers that way. Known guesses, to confirm at the first live run:
  - a rejected API key answers HTTP 401 `authentication_error` (`key-rejected-401.json`); Converse answered 403 `UnrecognizedClientException`;
  - the exact error bodies and their `type` values;
  - an error inside a 200 stream is the OpenAI-compatible `{ "error": { ... } }` object (`stream-error-first-event.json`, `stream-error-midstream.json`);
  - whether GLM-5 ever reports cached prompt tokens (`usage-cache.json` pins how the SDK would read `prompt_tokens_details.cached_tokens`; Bedrock gets no cache markers today);
  - a refusal arrives as `finish_reason: "content_filter"` with no content (`refusal.json`).
- `operation-not-allowed-400.json` mirrors the answer Converse gave the account for GLM-5 on 26 Nov 2026 (400 `ValidationException`, "Operation not allowed"); the engine classifies it as `model_unavailable`.
- `retry-after-ms` is NOT in any fixture: the test adds it to the retryable ones so the SDK's two retries wait 1 ms instead of 2 s and 4 s.

## Which live step records the real ones

The real recordings come from the opt-in live run that already exists, with `BedrockApiKey` through Infisical:

```bash
cd services
infisical run --env=dev --path=/services/backend -- pnpm run ai:live -- --provider bedrock
```

That command makes PAID calls to a real provider. It needs the owner's word, and the Build Box is told before each one. Nothing in this folder ran it, and nothing here may. A recording step (capture the response bodies and stream bytes of one plain answer, one tool call, one refusal-style stop and the error answers the account can provoke, scrub ids, replace the matching file) is a small addition to that run; it is not built yet. When a real file replaces one of these, its `source` line says "recorded on <date>", and a mismatch shows up as a red case in `mantle-contract.test.ts`.

## Shape of a file

`description`, `source`, then:

- `status` (default 200) and `headers`;
- `completion`: the non-streaming 200 body (`chat.completion`);
- `events`: the `data:` events of the streaming 200 body (`chat.completion.chunk`, or an error object); the test adds `data: [DONE]`;
- `error`: the body of a non-200 answer;
- `fault`: `timeout` or `network`, no answer at all.
