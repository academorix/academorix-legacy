/*
 * The cells of a code field (components/code-field.tsx): a code is written with separators, the
 * field holds only its letters, digits and hidden marks. The reading lives in the shared package
 * (`@academorix/logic`, one copy for every app; it also takes Arabic-Indic and Persian digits).
 */
export { codeCells, codeGroups, withSeparators } from "@academorix/logic";
