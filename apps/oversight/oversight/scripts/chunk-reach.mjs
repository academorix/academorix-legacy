/*
 * Which files of a build output something refers to (`vite.config.ts` leaves out the rest). Pure, so
 * `src/functions/__tests__/chunk-reach.test.ts` checks it. A file is reached when a root, or a file already
 * reached, holds its file name: a static import, the preload list of a dynamic import, a worker URL.
 */

const NAME = /[\w.-]+\.(?:js|css)/g;

/**
 * The keys of `texts` (output path to file text) that the roots reach. `roots` are paths (entry chunks) and
 * `rootTexts` are texts that only name files (the page). A file name matches the path that ends with it.
 */
export function reachedFiles(texts, roots, rootTexts = []) {
  const byName = new Map();
  for (const key of texts.keys()) byName.set(key.slice(key.lastIndexOf("/") + 1), key);
  const named = (text) =>
    (text.match(NAME) ?? []).flatMap((n) => (byName.has(n) ? [byName.get(n)] : []));
  const reached = new Set();
  const queue = [...roots, ...rootTexts.flatMap(named)];
  while (queue.length) {
    const key = queue.pop();
    if (reached.has(key) || !texts.has(key)) continue;
    reached.add(key);
    queue.push(...named(texts.get(key)));
  }
  return reached;
}
