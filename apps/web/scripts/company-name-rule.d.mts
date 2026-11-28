/** Types of `company-name-rule.mjs` (ACA-2113), for the Studio seed's `--check`. */
export declare const COMPANY_NAME: string;
export declare const FORBIDDEN: RegExp;
export declare const COMPANY_FORMS: RegExp;
export declare const EMIRATE: RegExp;
export declare const SCOPE: readonly string[];
export declare const TEXT: RegExp;
export declare const LICENCE_DETAILS: RegExp;
export declare const NAME_OR_LICENCE: RegExp;
export declare const HISTORY_EXEMPT: Readonly<Record<string, string>>;
export declare const RULE_FILES: Readonly<Record<string, string>>;
export declare const PLACES_ONLY: Readonly<Record<string, string>>;
export declare const LEGAL_TEXT_PATHS: Readonly<Record<string, string>>;
export declare function isAllowlisted(path: string): boolean;
export declare function isPlacesOnly(path: string | undefined): boolean;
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
