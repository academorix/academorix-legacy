import type { VisitPhoto } from "@academorix/oversight-api";

/*
 * The photos of a checklist item or a finding, as the server lists them (`photoList`: one object per
 * photo with its name, its file when there is one, and the scan of that file). A write sends the
 * item's photos back by file id (`photoFileIds`) and by name for a photo with no file (`photos`), read
 * from each object, never by the position of two lists. Pure, so it runs without React.
 */

/** What an answer sends to keep these photos (and to add `added` files after them). */
export function photoWrite(
  list: readonly VisitPhoto[],
  added: readonly string[] = [],
): { photos: string[]; photoFileIds: string[] } {
  const ids = new Set<string>();
  for (const photo of list)
    // A file the server found unsafe after the visit is not sent back: it would be refused.
    if (photo.fileId && photo.state !== "rejected") ids.add(photo.fileId);
  for (const id of added) ids.add(id);
  return {
    photos: list.filter((photo) => !photo.fileId).map((photo) => photo.name),
    photoFileIds: [...ids],
  };
}

/** The names, for the list under an item and the count. */
export const photoNames = (list: readonly VisitPhoto[]): string[] =>
  list.filter((photo) => photo.state !== "rejected").map((photo) => photo.name);
