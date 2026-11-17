/*
 * Skills challenge hooks (AI scope wave 2). Every key sits under "skills".
 *
 * Generated (F15): the teams read and the create, close, start, review and delete writes come from
 * `generated/hooks/skills.ts` (`pnpm gen:hooks`); the rest (the two reads that take an optional id,
 * the signed upload flow, `skillsKeys`) moved unchanged to `custom/skills.tsx`. This file keeps the
 * names screens import.
 */

export {
  useCloseSkillChallengeMutation as useCloseSkillChallenge,
  useCreateSkillChallengeMutation as useCreateSkillChallenge,
  useDeleteSkillAttemptMutation as useDeleteSkillAttempt,
  useReviewSkillAttemptMutation as useReviewSkillAttempt,
  useSkillTeams,
  useStartSkillAttemptMutation as useStartSkillAttempt,
} from "../generated/hooks/skills";
export * from "./custom/skills";
