# Robustness: evidence, retries, stopping

Source: the owner's ask (2026-10-18, "robust and do exactly what we need") and the lessons in `lessons.md`.

1. **Verify before you report.** Every "done" carries its evidence: the test command and its pass/fail
   line (quoted from the output), the PR URL, the commit sha, or the file path you checked. No evidence →
   say "not verified" and why.
2. **Never claim success without evidence.** A subagent's "all green" is a claim until you see the
   output it quotes. Re-check one item yourself (open the PR, read the file, look at the screenshot).
3. **Flaky tests: one retry at most.** Fails twice → it is real; classify it (product bug / test drift /
   environment) and report it.
4. **Two failed fix attempts → stop.** Report what you tried, the error, and your best guess. Don't try a
   third variation, don't widen the change, don't disable the test.
5. **Read, don't guess.** Open the file, the script header, `--help`, or the docs (context7, the vendor
   MCP) before using an API, a flag or a path. A schema or a command you haven't seen is a guess.
6. **Short reports.** Result first, then evidence, then what's left and owner items. ≤ 12 lines unless
   asked. No file dumps, no narration of every step.
7. **Guard plugin refusals are final.** An `academorix-guard:` message means the action is owner-only or
   has a safe alternative named in the message. Use the alternative or report; never rephrase the command
   to get around it.
- Probe marker: the zebra-quartz-1907 sentence proves rules load.
