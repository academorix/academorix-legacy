import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * ONBOARDING: the beta gate, the request form, the invitation, signing in by e-mail, the pilot
 * set-up and the plan. The gate and the sign-in run before anyone is signed in.
 */

/** What the beta and demo hosts show, and whether the gate asks for a code. Public. */
export const useBetaAccess = () =>
  useOversightRead("onboarding", "getBetaAccess", undefined, { staleTime: 10_000 });
/** Opening the demo signs an official in: everything is asked again. */
export const useRedeemBetaCode = () => useOversightWrite("redeemBetaCode", "all");
export const useRequestBetaAccess = () => useOversightWrite("requestBetaAccess", ["onboarding"]);
export const useBetaInvitation = () => useOversightRead("onboarding", "getBetaInvitation");
export const useAnswerBetaInvitation = () => useOversightWrite("answerBetaInvitation", "all");

export const useSignInHelp = () =>
  useOversightRead("onboarding", "getSignInHelp", undefined, { staleTime: 60_000 });
export const useStartEmailSignIn = () => useOversightWrite("startEmailSignIn", "all");
export const useAskForAccess = () => useOversightWrite("askForAccess", ["onboarding"]);

/** The pilot set-up. Asked only by an official who may open it. */
export const usePilotSetup = (enabled = true) =>
  useOversightRead("onboarding", "getPilotSetup", undefined, { enabled });
export const useSavePilotStep = () => useOversightWrite("savePilotStep", ["onboarding"]);
export const useInvitePilotAcademies = () =>
  useOversightWrite("invitePilotAcademies", ["onboarding"]);

export const usePlan = (enabled = true) =>
  useOversightRead("onboarding", "getPlan", undefined, { enabled });
export const useChooseHosting = () => useOversightWrite("chooseHosting", ["onboarding"]);
export const useAcceptQuote = () => useOversightWrite("acceptQuote", ["onboarding"]);
export const useRequestBriefing = () => useOversightWrite("requestBriefing", ["onboarding"]);
