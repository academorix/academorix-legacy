import { PHONE } from "@academorix/domain";

/*
 * The one email and phone shape. Both live in the domain's athlete drafts (`isEmail`, `PHONE`);
 * an app never declares its own pattern.
 */
export { isEmail, PHONE } from "@academorix/domain";

/** A phone number as the registration forms accept it: optional "+", 7 to 20 digits, spaces, "()" and "-". */
export function isPhone(text: string): boolean {
  return PHONE.test(text.trim());
}
