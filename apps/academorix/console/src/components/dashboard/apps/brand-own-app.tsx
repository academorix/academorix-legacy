import { buttonVariants } from "@heroui/react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { DisclosureSection, LifecycleChip } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";

import { SettingsCard } from "../settings/kit";

/*
 * The academy's own app in the stores, shown as Coming (R1-48, owner decision 30): it is not
 * offered, so these pages explain what is coming and what members use today, and carry no buy,
 * order or start button. Three parts: what it is (`BrandOwnApp`), what a build would hold
 * (`BrandOwnAppBuild`) and how it would be ordered (`BrandOwnAppOrder`, in Apps with the price from
 * the server, never from here). Nothing is queued, built or charged by these pages.
 */

function Part({ body, steps }: { body: string; steps: readonly string[] }) {
  return (
    <div className="space-y-2 px-4 pb-4">
      <p className="type-small text-muted">{body}</p>
      <ul className="list-disc space-y-1 ps-5 type-small">
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </div>
  );
}

export function BrandOwnAppBuild() {
  const { t } = useI18n();
  return (
    <Part
      body={t("console.brand.r148.app.build.body")}
      steps={[
        t("console.brand.r148.app.build.s1"),
        t("console.brand.r148.app.build.s2"),
        t("console.brand.r148.app.build.s3"),
        t("console.brand.r148.app.build.s4"),
      ]}
    />
  );
}

export function BrandOwnAppOrder() {
  const { t } = useI18n();
  return (
    <Part
      body={t("console.brand.r148.app.order.body")}
      steps={[t("console.brand.r148.app.order.s1"), t("console.brand.r148.app.order.s2")]}
    />
  );
}

export function BrandOwnApp({ children }: { children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <SettingsCard
      action={<LifecycleChip label={t("console.brand.r148.app.coming")} status="pending" />}
      helper={t("console.brand.r148.app.helper")}
      title={t("console.brand.r148.app.title")}
    >
      <div className="space-y-3 px-4 pb-4 sm:px-5" data-testid="brand-own-app">
        <p className="type-small">{t("console.brand.r148.app.today")}</p>
        {children}
        <Link className={buttonVariants({ size: "sm", variant: "tertiary" })} to="/apps">
          {t("console.brand.r148.app.apps")}
        </Link>
      </div>
    </SettingsCard>
  );
}

/** The three parts together, as the Branding page mounts them. */
export function BrandOwnAppPage() {
  const { t } = useI18n();
  return (
    <BrandOwnApp>
      <DisclosureSection title={t("console.brand.r148.app.build.title")}>
        <BrandOwnAppBuild />
      </DisclosureSection>
      <DisclosureSection title={t("console.brand.r148.app.order.title")}>
        <BrandOwnAppOrder />
      </DisclosureSection>
    </BrandOwnApp>
  );
}
