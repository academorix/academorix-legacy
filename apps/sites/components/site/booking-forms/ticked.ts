/*
 * The consent boxes a registration form posted: the ids of the ticked boxes ("guardian", "terms"), not
 * a count. The server works out which are required for this child and site and stores which were
 * given; a hand-made post cannot claim a consent by sending a number. Only well-formed ids pass, each
 * once, at most eight.
 */
const ID = /^[a-z][a-z0-9_-]{0,31}$/;

export function tickedOf(fd: FormData): string[] {
  const out: string[] = [];
  for (const v of fd.getAll("consent"))
    if (typeof v === "string" && ID.test(v) && !out.includes(v) && out.length < 8) out.push(v);
  return out;
}
