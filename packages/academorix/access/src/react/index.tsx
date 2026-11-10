import { createIamReact, type IamProviderProps } from "@academorix/iam/react";

import {
  academorixIam,
  type AcademorixCondition,
  type AcademorixPermission,
  type AcademorixRole,
  type AcademorixSubject,
} from "../iam";

/*
 * The React bindings bound to Academorix's catalog. No DOM, no React Native: the same provider
 * and hooks serve the console and the app. They hide UI only; the server re-checks every request.
 *
 *   <IamProvider subject grants scopePath>   once, under the session
 *   useCan("athletes.edit", athlete)          boolean
 *   <Can I="invoices.refund" on={invoice} fallback={…}>…</Can>
 *   useExplain("athletes.edit", athlete)      why / why not (Access UI)
 */
export * from "@academorix/iam/react";

const bound = createIamReact(academorixIam);

export const IamProvider = bound.IamProvider;
export const useCan = bound.useCan;
export const useCanFn = bound.useCanFn;
export const useExplain = bound.useExplain;
export const Can = bound.Can;

export type AcademorixIamProviderProps = IamProviderProps<
  AcademorixRole,
  AcademorixPermission,
  AcademorixCondition,
  AcademorixSubject
>;
