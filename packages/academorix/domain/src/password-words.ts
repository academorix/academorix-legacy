/**
 * Service-specific words a password may not be (NIST SP 800-63B §3.1.1.2): the product's own
 * name and its obvious variants. The identity package's common-password list names no product,
 * so each surface that checks passwords adds these at start-up (`addCommonPasswords`).
 */
export const PRODUCT_PASSWORD_WORDS = ["academorix", "academorix1", "academorix123"] as const;
