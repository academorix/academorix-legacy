/** Types of `company-name-rule.mjs` (ACA-2113), for the Studio seed's `--check`. */
export declare const LEGAL_FORM: string;
export declare const COMPANY_NAME: string;
export declare const UNREGISTERED_NAME: string;
export declare const EXEMPT: Readonly<Record<string, string>>;
export declare const HISTORY_SCOPE: Readonly<Record<string, string>>;
export declare const HISTORY: Readonly<Record<string, string>>;
export declare function isHistory(path: string | undefined): boolean;
export declare const SWITCH_POINT: string;
export declare function isSwitchLine(path: string | undefined, line: string): boolean;
export declare const NEGATIVE_TEST_LINES: Readonly<
  Record<string, { readonly reason: string; readonly lines: readonly string[] }>
>;
export declare function isNegativeTestLine(path: string | undefined, line: string): boolean;
export declare const FORBIDDEN: RegExp;
export declare const COMPANY_FORMS: RegExp;
export declare const LICENCE_DETAILS: RegExp;
export declare const EMIRATE: RegExp;
export declare const SCOPE: readonly string[];
export declare const TEXT: RegExp;
export declare const ALLOWLIST: Readonly<Record<string, string>>;
export declare const PLACE_ONLY: Readonly<Record<string, string>>;
export declare const LEGAL_TEXT_PATHS: Readonly<Record<string, string>>;
export declare function isAllowlisted(path: string): boolean;
export declare function isPlaceOnly(path: string | undefined): boolean;
export declare function holdsLegalText(path: string | undefined): boolean;
export declare function legalTextStrings(): Set<string>;
export declare function isLegalText(s: string, legal: Set<string>): boolean;
export declare function isLegalTranslation(
  key: unknown,
  value: unknown,
  legal: Set<string>,
): boolean;
export declare function violations(text: string, legal: Set<string>, path?: string): number[];
export declare function stringsOf(value: unknown): Generator<string>;
export declare function isLegalTextDocument(doc: unknown): boolean;
export declare function documentViolations(doc: unknown, legal: Set<string>): string[];
