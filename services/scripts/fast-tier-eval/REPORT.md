# Fast-tier successor eval (ACA-2642)

The CTO names the fast-tier successor from this report by **15 Dec 2026**. The model in effect,
Z.ai GLM-4.7 Flash (`zai.glm-4.7-flash`), is **Legacy on Bedrock with end of life 2027-03-30**
(model card); Ops starts warning on 2027-01-29.

This file is the hand-off: the candidates with their ids, prices, data terms and legal-list
status (research, read 2026-11-30), **empty quality and latency columns that the live run fills
in**, the exact run command, and the cost of one run. Nothing here changes production: the fast
tier's allow-list, `ai.model.fast` and every flag stay as they are.

What is in this folder:

- `golden.json`: 48 synthetic prompts, 24 English and 24 Arabic (Modern Standard Arabic, written
  first-hand), mirroring the fast tier's real jobs (`TIER_MAP` in
  `services/platform/ai/src/modules/ai/functions/routing.function.ts`): classify (`assistant.classify`, the product's prompt word for
  word), support triage to JSON (`operator.ticket-triage`, the product's prompt word for word),
  extraction to JSON (`coach.session-notes`), conversation titles (`assistant.title`), short
  replies (`family.thread-summary`, `match.halftime-points`, `stories.caption`,
  `coach.assessment-wording`) and short translations both ways (`family.translate`). Six cases
  carry a prompt-injection line. Every name, place, amount and thread is invented; the set refuses
  anything that looks like an e-mail address or a phone number.
- `score.ts`: the scorer. Every check is a plain rule (exact label, JSON fields, word and line
  counts, script share, required and banned terms, shape); no model judges another. Arabic is
  normalised first (diacritics, alef / ya / ta marbuta forms, Arabic-Indic digits). Every case has
  a hand-written reference answer that must score 100% (tested), so no rubric asks for the
  impossible.
- `harness.ts`, `bedrock-call.ts`, `../ai-fast-tier-eval.ts`: the run. One call at a time,
  Bedrock in **eu-north-1 only**, through the same SDK adapters as the engine (Mantle Chat
  Completions, or Converse for Claude and Nova), no SDK retries, no temperature (as the product).
  It signs with SigV4 from the AWS profile named by `AWS_PROFILE`, resolved inside the run's own
  process (see "Open decision" under How to run); it refuses a Bedrock API key, exported
  keys (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`), a missing
  `AWS_PROFILE`, CI, test runners and any other Region, and never prints a credential, a prompt or
  an answer.
- Tests (`*.test.ts`, no network): scorer, golden set (size, balance, synthetic, references score
  100%, legal-list flags tied to the provider list), run logic, credential gate.

## Candidates and results

Quality is the mean score over all 48 cases. **EN / AR** split by the language the model reads;
**AR out** is the cases that must be answered in Arabic. p50 / p95 are wall-clock per call from
the machine running it. The run fills the empty columns (`results.md` in the run's output folder
has the same measures, ready to paste).

| Model id (as called) | Maker | Endpoint | Processed in | Price in / out per 1M (USD, Standard, eu-north-1) | Lifecycle | Legal list | Quality | EN | AR | AR out | p50 | p95 | Input tokens | Output tokens |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `zai.glm-4.7-flash` (in effect) | Z.ai | Mantle | eu-north-1 (In-Region) | 0.080 / 0.480 | Legacy, EOL 2027-03-30 | listed | | | | | | | | |
| `eu.anthropic.claude-haiku-5-5` | Anthropic | Converse (EU geo profile) | Frankfurt, Stockholm, Milan, Spain, Ireland, Paris | 0.110 / 0.550 | Active, EOL not before 2027-10-07 | listed (flags 2, 3) | | | | | | | | |
| `openai.gpt-oss-20b` | OpenAI (open weights) | Mantle | eu-north-1 (In-Region) | 0.070 / 0.300 | Active | listed | | | | | | | | |
| `openai.gpt-oss-120b` | OpenAI (open weights) | Mantle | eu-north-1 (In-Region) | 0.150 / 0.600 | Active | listed | | | | | | | | |
| `qwen.qwen3-32b` | Qwen (Alibaba Cloud) | Mantle | eu-north-1 (In-Region) | 0.150 / 0.600 | Active (32K context) | **NEW MAKER** (flag 1) | | | | | | | | |
| `minimax.minimax-m2.5` (fallback today) | MiniMax | Mantle | eu-north-1 (In-Region) | 0.360 / 1.440 | Active | listed | | | | | | | | |
| `amazon.nova-lite-v1:0` | Amazon | Converse | eu-north-1 (In-Region) | 0.065 / 0.260 | Active | listed | | | | | | | | |
| `eu.amazon.nova-micro-v1:0` | Amazon | Converse (EU geo profile) | Frankfurt, Stockholm, Ireland, Paris | 0.038 / 0.152 | Active | listed (flag 2) | | | | | | | | |
| `eu.amazon.nova-2-lite-v1:0` (opt-in, `--models`) | Amazon | Converse (EU geo profile) | Frankfurt, Stockholm, Milan, Spain, Ireland, Paris | 0.363 / 2.992 | Active | listed (flag 2) | | | | | | | | |

Quality by job (classify, triage, extract, title, short-reply, translate) is printed by the run as
a second table; paste it here.

### Data terms (every candidate: Amazon Bedrock is the processor)

- **No training on inputs:** "your content is not used to improve the base models and is not
  shared with any model providers"; neither AWS nor third-party providers "will use any inputs
  to or outputs from Amazon Bedrock to train" Nova, Titan or third-party models
  (Bedrock FAQ, https://aws.amazon.com/bedrock/faqs/).
- **The maker never sees prompts:** models run in a Bedrock-owned Model Deployment Account per
  provider; "model providers don't have access to those accounts, they don't have access to
  Amazon Bedrock logs or to customer prompts and completions"
  (https://docs.aws.amazon.com/bedrock/latest/userguide/data-protection.html).
- **Retention:** an account / project data-retention mode (`none`, `default`, `aws_review`);
  "Amazon Bedrock does not share your content with model providers for any current mode". Under
  `default`, model-specific abuse-detection retention applies only to OpenAI models other than
  gpt-oss (classifier-flagged traffic, 30 days) and Claude Fable 5.x; **none of the candidates
  above is on that list** (gpt-oss-20b / 120b are named as excluded)
  (https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html,
  https://docs.aws.amazon.com/bedrock/latest/userguide/abuse-detection.html).
- **Where inputs are processed:** In-Region ids stay in eu-north-1. `eu.` ids are EU geographic
  cross-Region profiles: Bedrock picks a Region of the profile (listed above, from each model card
  for source eu-north-1); traffic stays on the AWS network, and CloudTrail records the Region used
  in `additionalEventData.inferenceRegion`
  (https://docs.aws.amazon.com/bedrock/latest/userguide/cross-region-inference.html).
- Claude Haiku 5.5 is sold through AWS Marketplace (billed under Anthropic as seller); the data
  path is still Bedrock's.

### Legal-list check (CTO note: a new maker may need a DPA notice)

Checked against the provider list (`packages/academorix/api/src/core/platform/bedrock-offers.ts`:
`BEDROCK_MODEL_INFO` = Z.ai, Moonshot AI, MiniMax, OpenAI; `MODEL_TIER_PARKED` = Anthropic) and the
sub-processor list (`apps/academorix/docs/src/internal/policies/sub-processors.md`: Amazon Web Services (Amazon Bedrock),
Anthropic). `golden.test.ts` keeps the flags tied to that list.

1. **Qwen / Alibaba Cloud (`qwen.qwen3-32b`) is a new maker**: in neither list. A DPA notice may be
   needed before any production use (legal / CTO).
2. **EU geo profiles process outside Stockholm** (`eu.anthropic.claude-haiku-5-5`,
   `eu.amazon.nova-micro-v1:0`, `eu.amazon.nova-2-lite-v1:0`): the sub-processor row says
   "Stockholm, `eu-north-1`, in-region only". Choosing one of them is a processing-location
   change: the public text and the DPIA must name the EU Regions first (as `bedrock-offers.ts`
   already says for any non-In-Region offer). Haiku 5.5 and Nova Micro have no In-Region option in
   eu-north-1.
3. **Claude on Bedrock is not granted on our account today** (owner's note 28 Nov,
   `MODEL_TIER_PARKED`): expect `AccessDeniedException` or a Marketplace subscription error for
   Haiku 5.5 until access is granted; the run records it as errors and goes on.
4. Observation, not caused by this work: the DPA v2.2 Annex C says "Amazon Bedrock: AI analysis,
   Ireland", while the sub-processor list and the code say Stockholm (eu-north-1).
5. Observation: `openai.gpt-oss-20b` now HAS a Stockholm price in the AWS Price List
   (`EUN1-openai.gpt-oss-20b-mantle-{input,output}-tokens-standard`, US$0.07 / US$0.30,
   publication 2026-11-29). `bedrock-offers.ts` gives it no offer because none was listed on
   28 Nov; adding the offer and its price is the owner step already written there. Not done here
   (no production change in this lane).

### Pick conditions (CTO, 30 Nov)

Any candidate may win on the numbers, but some picks need a step first, before production use:

- **A Qwen pick** (`qwen.qwen3-32b`) needs a DPA notice (new maker, flag 1).
- **An `eu.*` geo profile pick** (`eu.anthropic.claude-haiku-5-5`, `eu.amazon.nova-micro-v1:0`,
  `eu.amazon.nova-2-lite-v1:0`) needs the legal text (the sub-processor list) and the DPIA updated
  first (flag 2).
- **A Haiku pick** (`eu.anthropic.claude-haiku-5-5`) needs Claude enabled on Bedrock for the
  account (flag 3); until then the run can only record its errors.

### Not evaluated, and why

| Model | Why not |
| --- | --- |
| Claude Haiku 4.5 (In-Region on Mantle) | Older generation; US$1.10 / US$5.50 regional, about ten times the fast tier's price |
| GLM-4.7, GLM-5, Kimi K2.5, MiniMax M2.1 | Main / deep-tier class, or a predecessor of a listed candidate |
| GLM-5.3, Kimi K3 / K3.1, GPT-6 / GPT-5.x, Grok 4.x, Claude Fable / Mythos | Global cross-Region profile only from eu-north-1 (never an offer), or not fast-tier class |
| Ministral 3B / 8B / 14B, Gemma 3 / 4, Llama 3.x / 4, Nemotron Nano | No eu-north-1 availability on the Regional availability page (read 2026-11-30) |
| Qwen3-Coder-30B-A3B, Qwen3 Coder 480B, Devstral 2 | Code models |
| DeepSeek V3.1 / V3.2, Qwen3 235B, Nemotron 3 Super 120B, Pixtral Large | Large models, not fast-tier class |
| GPT OSS Safeguard 20B / 120B | Safety classifiers, not general text models |

The current Z.ai fast line on Bedrock is GLM-4.7 Flash only (Z.AI models: GLM 4.7, GLM 4.7 Flash,
GLM 5, GLM 5.3); there is no newer GLM Flash to test.

Sources (read 2026-11-30): model cards
https://docs.aws.amazon.com/bedrock/latest/userguide/model-cards.html (each candidate's card is
linked in `models.ts`); Regional availability
https://docs.aws.amazon.com/bedrock/latest/userguide/models-region-compatibility.html; AWS Price
List offer files for eu-north-1
https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/eu-north-1/index.json
(publication 2026-11-29T01:48:22Z) and
https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrockFoundationModels/current/eu-north-1/index.json
(publication 2026-11-23T09:58:41Z; Claude Haiku 5.5 regional "Standard" row, not the cheaper
"Global" row); Bedrock pricing page https://aws.amazon.com/bedrock/pricing/ (its GLM-4.7 Flash and
MiniMax M2.5 Stockholm rows match); Mantle chat completions and IAM
https://docs.aws.amazon.com/bedrock/latest/userguide/inference-chat-completions-mantle.html.

## How to run (Lukas or the CTO; never on box 1, which has no AWS credentials)

**Status (30 Nov): the profile does not exist yet.** Creating the Bedrock eval role and the
`academorix-bedrock-eval` profile is an IAM change, so it goes through the owner / CTO like any
IAM change. The live run is due by **15 Dec 2026**, in time for the pick.

The run needs an AWS profile for a **Bedrock eval role** in the account that holds Academorix's
Bedrock access in eu-north-1 (testing belongs in the Academorix / Figentra account, owner rule
17 Nov). The profile name used below is `academorix-bedrock-eval`. The role needs inference only,
in eu-north-1 (plus the destination Regions of the EU profiles for the `eu.` ids). A sketch, to
adjust to the account:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "MantleChatCompletions",
      "Effect": "Allow",
      "Action": "bedrock-mantle:CreateInference",
      "Resource": "*",
      "Condition": { "StringEquals": { "aws:RequestedRegion": "eu-north-1" } }
    },
    {
      "Sid": "ConverseNovaAndClaude",
      "Effect": "Allow",
      "Action": "bedrock:InvokeModel",
      "Resource": [
        "arn:aws:bedrock:eu-north-1::foundation-model/amazon.nova-lite-v1:0",
        "arn:aws:bedrock:eu-north-1:<account-id>:inference-profile/eu.amazon.nova-micro-v1:0",
        "arn:aws:bedrock:eu-north-1:<account-id>:inference-profile/eu.amazon.nova-2-lite-v1:0",
        "arn:aws:bedrock:eu-north-1:<account-id>:inference-profile/eu.anthropic.claude-haiku-5-5",
        "arn:aws:bedrock:*::foundation-model/amazon.nova-micro-v1:0",
        "arn:aws:bedrock:*::foundation-model/amazon.nova-2-lite-v1:0",
        "arn:aws:bedrock:*::foundation-model/anthropic.claude-haiku-5-5"
      ]
    }
  ]
}
```

First a dry run (no network, no credentials; proves the set, the scorer and the report):

```bash
cd ~/Projects/figentra/products/academorix-legacy/services && PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false pnpm --config.verify-deps-before-run=false ai:fast-eval -- --dry-run
```

Then the live run. Name the profile only; it is resolved inside the run's own process. Never
export credentials into the shell (no `aws configure export-credentials`, no keys in the
environment): secrets are never decrypted into a session. The run refuses to start when
`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` or `AWS_BEARER_TOKEN_BEDROCK` is
set, or when `AWS_PROFILE` is not, and it never prints or writes a credential:

```bash
cd ~/Projects/figentra/products/academorix-legacy/services && AWS_PROFILE=academorix-bedrock-eval PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false pnpm --config.verify-deps-before-run=false ai:fast-eval -- --repeat 3 --out "$HOME/aca-2642-fast-tier-run"
```

**Open decision (CTO): the in-process credential path.** The harness calls Bedrock through
`@ai-sdk/amazon-bedrock` (the engine's adapter), which signs with aws4fetch and reads only
`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` or a `credentialProvider` function. It has no
profile chain, and the services workspace has no AWS SDK v3 package that carries one (only
`@opennextjs/aws` in apps/academorix/landing pulls the AWS SDK). The freeze forbids adding
`@aws-sdk/credential-provider-node` for a dev-only tool, so until the CTO picks the path the
command stops with exit 2 after the gate (`LIVE_RUN_BLOCKER` in `bedrock-call.ts`) and makes no
call. The fix, once picked, is one provider function in `bedrockCaller` and `LIVE_RUN_BLOCKER`
set to `null`; the command above stays as it is.

Options: `--models id,id` (a subset, or add `eu.amazon.nova-2-lite-v1:0`), `--repeat n` (more
latency samples; 3 recommended for a stable p95), `--max-output n` (default 1024), `--estimate`
(print the cost bound and stop). Output: `run.json` (every call with its checks and the synthetic
answer) and `results.md` (the filled tables). Exit 1 when a model failed every call (for example
Claude not granted); the other models' results are still written.

## Cost of one run

Upper bound (every call spends the full 1024-token output budget; input counted as one token per
two characters), default 8 models x 48 cases x `--repeat 1` = 384 calls: **US$0.23**
(GLM-4.7 Flash 0.025, Haiku 5.5 0.028, gpt-oss-20b 0.016, gpt-oss-120b 0.031, Qwen3 32B 0.031,
MiniMax M2.5 0.075, Nova Lite 0.014, Nova Micro 0.008). With `--repeat 3` (1,152 calls): **at most
about US$0.68**. Adding Nova 2 Lite: up to US$0.15 more per repeat. Real answers are short, so the
real cost is a small fraction of the bound.
