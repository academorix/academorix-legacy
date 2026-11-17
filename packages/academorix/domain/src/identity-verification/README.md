# Identity verification

The KYC and KYB contract (ADR 0012): normalised case statuses and reason codes (`contract.ts`), the
versioned policy that decides who must be verified, how, and for how long (`policy.ts`), and the
provider-neutral adapter interface that returns Academorix-owned enums and never a provider's status
names or raw payloads (`provider.ts`). Pure types and rules; `services/platform/verification` owns
storage, endpoints and the adapters.
