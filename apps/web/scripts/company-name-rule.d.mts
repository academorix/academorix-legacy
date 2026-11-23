/** Types of `company-name-rule.mjs` (ACA-2113), for the Studio seed's `--check`. */
export declare const COMPANY_NAME: string;
export declare const FORBIDDEN: RegExp;
export declare const SCOPE: readonly string[];
export declare const ALLOWLIST: Readonly<Record<string, string>>;
export declare function isAllowlisted(path: string): boolean;
export declare function legalTextStrings(): Set<string>;
export declare function isLegalText(s: string, legal: Set<string>): boolean;
export declare function violations(text: string, legal: Set<string>): number[];
export declare function stringsOf(value: unknown): Generator<string>;
export declare function documentViolations(doc: unknown, legal: Set<string>): string[];
