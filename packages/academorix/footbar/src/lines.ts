/**
 * Split a byte stream into text lines as it arrives — no buffering beyond the
 * current partial line, so a ~150 MB EPTS stream uses constant memory.
 */
export async function* readLines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      rest += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = rest.indexOf("\n")) >= 0) {
        const line = rest.slice(0, nl).replace(/\r$/, "");
        rest = rest.slice(nl + 1);
        if (line.trim()) yield line;
      }
    }
    rest += decoder.decode();
    if (rest.trim()) yield rest.replace(/\r$/, "");
  } finally {
    reader.releaseLock();
  }
}

/** Test/helper: a ReadableStream from strings (each chunk may split lines anywhere). */
export function streamFromChunks(chunks: readonly string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (i < chunks.length) c.enqueue(enc.encode(chunks[i++]));
      else c.close();
    },
  });
}

/**
 * Split an EPTS row. The docs show `:`-separated rows while timestamps are ISO
 * 8601 (which contain `:`), so: prefer `,` / `;` / tab when present; otherwise
 * split on `:` and let the caller re-join the timestamp.
 */
export function splitRow(line: string): { parts: string[]; colon: boolean } {
  for (const d of [",", ";", "\t"])
    if (line.includes(d)) return { parts: line.split(d).map((s) => s.trim()), colon: false };
  return { parts: line.split(":").map((s) => s.trim()), colon: true };
}
