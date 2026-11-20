/*
 * A code or reference as the records carry it (`SP-AUH-2024-0618`, `CC-2026-027`, `REQ-2026-0115`):
 * the cross-surface rule sets it in Geist Mono, left to right. `Ltr` (public layout and case kit)
 * and `Code` use this to tell a code from a phone number or an address.
 */
const CODE = /^[A-Z]{2,5}(?:-[A-Z0-9]{2,5})*-\d{3,5}$/;

export function isCode(text: unknown): boolean {
  return typeof text === "string" && CODE.test(text);
}
