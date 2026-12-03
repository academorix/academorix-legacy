/**
 * The keys the phone's `t()` takes (ADR 0084 section 10, ACA-3070).
 *
 * The shared catalogue's keys (`AcademorixMessageKey`), plus the words phone modules keep in their own
 * locale namespaces (`src/modules/<m>/<id>.locale.ts`, `assets/lang/<locale>/<id>.json`), read by their
 * dotted keys under the declaration's `movedFrom` prefix. The phone's catalogues add them under the same
 * keys (src/functions/phone-namespaces.function.ts). When a namespace is added, its line here comes with it.
 */
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import type {
  AiPhoneWords,
  CardShareWords,
  CommunityPhoneWords,
  MedicalAccessWords,
  MedicalWords,
  VideoPhoneWords,
} from "../../functions/phone-namespaces.function";

/** The dotted leaf paths of a namespace file nested by path, each under `P.`. */
export type NamespaceKeys<T, P extends string> = {
  [K in keyof T & string]: T[K] extends string ? `${P}.${K}` : NamespaceKeys<T[K], `${P}.${K}`>;
}[keyof T & string];

/** Every key the phone's `t()` accepts: the shared catalogue's and the phone module namespaces'. */
export type MobileMessageKey =
  | AcademorixMessageKey
  | NamespaceKeys<CommunityPhoneWords, "mobile.community">
  | NamespaceKeys<MedicalWords, "mobile.medicalCard">
  | NamespaceKeys<MedicalAccessWords, "mobile.medicalAccess">
  | NamespaceKeys<CardShareWords, "mobile.cardShare">
  | NamespaceKeys<VideoPhoneWords, "mobile.video">
  | NamespaceKeys<AiPhoneWords, "mobile.ai">;
