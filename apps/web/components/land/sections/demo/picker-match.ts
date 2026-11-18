/**
 * The demo picker's search, pure so a node test can read it: case and diacritic insensitive
 * "contains" over an option's label (Latin accents, Arabic harakat and alef forms, Russian ё).
 */
export const fold = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ё/gi, "е")
    .toLocaleLowerCase();

/** Does the label contain the typed words (an empty or blank query matches everything)? */
export const matches = (label: string, query: string): boolean => {
  const q = query.trim();
  return q === "" || fold(label).includes(fold(q));
};
