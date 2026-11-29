/*
 * The suppression rules live in `../privacy` (a pure module `services/oversight` shares); the
 * fixture adapter applies them where the real figures job does.
 */
export { PRODUCT_MIN_COUNT, privacyFor, type Privacy, type PrivacyRules } from "../privacy";
