/*
 * The `/handoff` page's input (spec 054 OD-4, row 4.39): the mobile app opens
 * `/handoff#token=…&to=<console path>`. The fragment never reaches a server or a log.
 */

/** A same-origin console path with an optional plain query; anything else lands on "/". */
export function handoffTarget(to: string | null | undefined): string {
  return to && /^\/(?!\/)[\w\-/]*(\?[\w\-=&%.]*)?$/.test(to) ? to : "/";
}

export function readHandoff(hash: string): { token: string | null; to: string } {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  return { token: p.get("token") || null, to: handoffTarget(p.get("to")) };
}
