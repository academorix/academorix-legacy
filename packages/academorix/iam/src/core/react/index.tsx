import { createIamReact, type IamProviderProps } from "@academorix/iam-core/react";

import {
  academorixIam,
  type AcademorixCondition,
  type AcademorixPermission,
  type AcademorixRole,
  type AcademorixSubject,
} from "../access/academy";

/*
 * Academorix's React bindings: the product-free `createIamReact` (@academorix/iam-core/react)
 * bound to Academorix's catalog. No DOM, no React Native: the same provider and hooks serve the
 * console and the app. They hide UI only; the server re-checks every request.
 */

export { createIamReact, type CanTarget, type IamProviderProps } from "@academorix/iam-core/react";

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
