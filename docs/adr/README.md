# Architecture decision records

One file per decision, numbered in order: `NNNN-<slug>.md`. Format: Status, Date, Deciders, Context,
Decision, Consequences, Revival trigger.

| ADR                                    | Title                                                                                           | Status   |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- | -------- |
| [0001](0001-delegation-to-opencode.md) | Delegation: bounded work goes to opencode (GLM-5 on Bedrock), design and review stay on Claude | Accepted |
| [0002](0002-ai-engine.md)              | The AI engine: `services/ai` (os tier) on the AI SDK core, Bedrock default; capabilities in `assistant` | Accepted |
