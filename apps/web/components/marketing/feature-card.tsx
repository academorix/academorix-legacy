import type { Feature } from "./features";

export function FeatureCard({ feature, headingLevel = "h3" }: { feature: Feature; headingLevel?: "h3" | "h4" }) {
  const Icon = feature.icon;
  const H = headingLevel;
  return (
    <li className="flex flex-col gap-3 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow)">
      <span className="flex size-10 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
        <Icon aria-hidden className="size-5" />
      </span>
      <H className="type-h2">{feature.title}</H>
      <p className="type-body text-muted">{feature.body}</p>
    </li>
  );
}
