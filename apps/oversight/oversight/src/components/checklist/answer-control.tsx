import type { ComponentType } from "react";

import { ChoiceAnswer } from "@/components/checklist/choice-answer";
import { DateAnswer } from "@/components/checklist/date-answer";
import { FilesAnswer } from "@/components/checklist/files-answer";
import { MeasureAnswer } from "@/components/checklist/measure-answer";
import { OutcomeAnswer } from "@/components/checklist/outcome-answer";
import { RecordAnswer } from "@/components/checklist/record-answer";
import { SampleAnswer } from "@/components/checklist/sample-answer";
import { SignatureAnswer } from "@/components/checklist/signature-answer";
import { TextAnswer } from "@/components/checklist/text-answer";
import type { AnswerControlProps } from "@/components/checklist/types";
import { FAMILY_OF, type AnswerFamily } from "@/functions/checklist-draft.function";

/*
 * The control of each answer family: one component per family, found by the item's type
 * (`lib/checklist-draft.ts` `FAMILY_OF`), never a switch over the seventeen types.
 */
const CONTROLS: Readonly<Record<AnswerFamily, ComponentType<AnswerControlProps>>> = {
  outcome: OutcomeAnswer,
  choice: ChoiceAnswer,
  measure: MeasureAnswer,
  text: TextAnswer,
  date: DateAnswer,
  files: FilesAnswer,
  sample: SampleAnswer,
  record: RecordAnswer,
  signature: SignatureAnswer,
};

export function AnswerControl(props: AnswerControlProps) {
  const Control = CONTROLS[FAMILY_OF[props.item.type]];
  return <Control {...props} />;
}
