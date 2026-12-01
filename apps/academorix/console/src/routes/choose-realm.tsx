import { useMyRealms } from "@academorix/api/react";
import { initialOf } from "@academorix/ui/web";
import { Button, Card, Checkbox, Chip, Radio, RadioGroup, Spinner } from "@heroui/react";
import { useMemo, useState } from "react";
import { Navigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { BrandLogo } from "@/components/appearance/brand-logo";
import { ErrorNote } from "@/components/dashboard/ui";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";
import {
  preferredRealm,
  readRealmChoice,
  realmName,
  realmOpenUrl,
  realmRoleKey,
  shouldChooseRealm,
  writeRealmChoice,
  type RealmPlace,
} from "@/functions/realm-choice";

/*
 * "Choose where to go" (board AuthRealmStates E, "One account, two realms"; CTO 28 Nov 2026). After
 * a sign-in on the platform host, a person who holds places of more than one kind sees each with
 * its context (crest, name, their role, the address it opens on) and picks one; each opens on its
 * own address and the two are never mixed. The places are the server's (`GET /me/realms`: only the
 * caller's own; an authority place without an authority session). Anyone with one place, or
 * academies only, goes straight to the console as before. "Open this one first next time" picks
 * it first on this device (a per-viewer convenience; nothing else depends on it).
 */

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

function PlaceCrest({ place, name }: { place: RealmPlace; name: string }) {
  return (
    <BrandLogo
      fallback={
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-control bg-accent type-small font-semibold text-accent-foreground"
        >
          {initialOf(name)}
        </span>
      }
      logo={{ light: place.logoUrl, dark: place.logoUrl }}
      size={40}
    />
  );
}

export default function ChooseRealmPage() {
  const { t, locale } = useI18n();
  const { me, status } = useConsoleSession();
  const realms = useMyRealms(status === "ready");
  const places = useMemo(() => realms.data ?? [], [realms.data]);
  // The place picked first: this device's remembered one while it is listed, else the first.
  const [remembered] = useState(() => readRealmChoice(storage()));
  const [picked, setPicked] = useState<string | null>(null);
  const [remember, setRemember] = useState(remembered !== null);
  const [leaving, setLeaving] = useState(false);
  const selected = picked ?? preferredRealm(places, remembered);

  if (status === "signed_out") return <Navigate replace to="/sign-in?next=%2Frealms" />;
  // One place, or academies only: the console as before.
  if (realms.isSuccess && !shouldChooseRealm(places)) return <Navigate replace to="/" />;

  const chosen = places.find((p) => p.id === selected) ?? null;
  const chosenName = chosen ? realmName(chosen, locale) : "";
  const open = () => {
    const url = chosen ? realmOpenUrl(chosen) : null;
    if (!chosen || !url) return;
    writeRealmChoice(storage(), remember ? chosen.id : null);
    setLeaving(true);
    window.location.assign(url);
  };

  return (
    <AuthFrame context="signin" docTitle={t("auth.realm.choose.docTitle")}>
      <Card className="space-y-5 p-5" data-testid="choose-realm">
        <div className="space-y-2">
          {me?.user.email ? (
            <p className="type-small text-muted">
              <bdi dir="ltr">{me.user.email}</bdi>
            </p>
          ) : null}
          <h1 className="type-h3">{t("auth.realm.choose.title")}</h1>
          <p className="type-small text-muted">
            {t("auth.realm.choose.body", { count: places.length })}
          </p>
        </div>
        {realms.isError ? (
          <ErrorNote error={realms.error} onRetry={() => void realms.refetch()} />
        ) : !realms.isSuccess ? (
          <p className="flex items-center gap-2 type-small text-muted" role="status">
            <Spinner aria-hidden size="sm" />
            {t("auth.realm.choose.loading")}
          </p>
        ) : (
          <RadioGroup
            aria-label={t("auth.realm.choose.title")}
            className="grid w-full gap-2"
            value={selected ?? ""}
            variant="secondary"
            onChange={(v) => {
              if (places.some((p) => p.id === v)) setPicked(v);
            }}
          >
            {places.map((p) => {
              const name = realmName(p, locale);
              const canOpen = realmOpenUrl(p) !== null;
              return (
                <Radio key={p.id} className="mt-0! min-w-0" isDisabled={!canOpen} value={p.id}>
                  <Radio.Content className="flex w-full cursor-pointer items-center gap-3 rounded-surface border border-separator p-3 transition-colors data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-60 data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft">
                    <PlaceCrest name={name} place={p} />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="wrap-break-word type-small font-semibold">{name}</span>
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <Chip size="sm" variant="soft">
                          <Chip.Label>{t.dynamic(realmRoleKey(p), p.role)}</Chip.Label>
                        </Chip>
                        {p.host ? (
                          <bdi
                            className="min-w-0 truncate font-mono type-caption text-muted"
                            dir="ltr"
                          >
                            {p.host}
                          </bdi>
                        ) : (
                          <span className="type-caption text-muted">
                            {t("auth.realm.choose.noAddress")}
                          </span>
                        )}
                      </span>
                    </span>
                    <Radio.Control>
                      <Radio.Indicator />
                    </Radio.Control>
                  </Radio.Content>
                </Radio>
              );
            })}
          </RadioGroup>
        )}
        {realms.isSuccess ? (
          <>
            <Checkbox isSelected={remember} onChange={setRemember}>
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="type-small">{t("auth.realm.choose.remember")}</span>
              </Checkbox.Content>
            </Checkbox>
            <Button fullWidth isDisabled={!chosen} isPending={leaving} onPress={open}>
              {chosen
                ? t("auth.realm.choose.open", { name: chosenName })
                : t("auth.realm.choose.pick")}
            </Button>
          </>
        ) : null}
      </Card>
    </AuthFrame>
  );
}
