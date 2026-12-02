// Academorix file contract:
// Purpose: runs an async function over a list with at most `limit` calls in flight; results keep the list's order.
// Boundary: pure scheduling; the first rejection stops new work and is thrown once the calls already running settle.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md

/**
 * @template T, R
 * @param {readonly T[]} items
 * @param {number} limit - the most calls running at once (at least 1).
 * @param {(item: T, index: number) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
export async function mapLimit(items, limit, fn) {
  const results = Array.from({ length: items.length });
  let next = 0;
  let failed = false;
  let failure;
  const worker = async () => {
    while (!failed) {
      const i = next++;
      if (i >= items.length) return;
      try {
        results[i] = await fn(items[i], i);
      } catch (error) {
        if (!failed) {
          failed = true;
          failure = error;
        }
        return;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  if (failed) throw failure;
  return results;
}
