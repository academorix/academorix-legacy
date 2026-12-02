import type { DemoShow } from "@academorix/oversight-api";
import { useDemo, useSession } from "@academorix/oversight-api/react";
import {
  ArrowRotateLeft,
  Briefcase,
  Code,
  CreditCard,
  Flask,
  House,
  ListCheck,
  Magnifier,
  Sliders,
  Smartphone,
} from "@gravity-ui/icons";
import { Button, Dropdown, Header, Label, Separator } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { PersonAvatar } from "@/components/kit/kit";
import { LanguageSection } from "@/components/language-picker/language-picker";
import { MenuButton } from "@/components/menu-button/menu-button";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * The demo menu: sign in as another sample official (so the role-based hiding shows), show the
 * sample world as the other invented authority (white label and jurisdiction), open the two
 * public surfaces (the register and the academy portal), show a state of the product the sample
 * world is not in by default (design canvas, version 11: the first run and the others; each is
 * kept by the fixture until the reset), start the demo again (after a yes: it
 * throws away what the demo changed). It exists only while the session comes from the fixture
 * adapter; on a real server `useDemo().available` is false and nothing is drawn. Signing out is
 * in the account menu at the foot of the rail.
 */
/** The states the demo can switch on, in the order the menu lists them. */
const SHOWS: readonly DemoShow[] = [
  "firstRun",
  "safeguardingWithoutTriage",
  "registerBeforeFirstCycle",
  "brandNotPublished",
  "betaGate",
  "connectionLost",
];

export function DemoMenu() {
  const { t, td, text } = useI18n();
  const navigate = useNavigate();
  const demo = useDemo();
  const session = useSession();
  const [resetting, setResetting] = useState(false);

  // On a real server there is no demo: signing out is in the account menu at the foot of the rail.
  if (!demo.available) return null;

  const failed = () => notify.error(t("oversight.state.error.title"));
  const currentAuthority = demo.authorities.find((a) => a.current)?.id;

  const reset = () =>
    // The reset signs the sample official out, which takes this menu off the page: the promise
    // still settles, where a callback on `mutate` would be dropped.
    void demo.reset.mutateAsync({}).then(
      () => {
        notify.success(t("oversight.demo.resetDone"));
        void navigate("/");
      },
      () => {
        setResetting(false);
        failed();
      },
    );

  return (
    <>
      <MenuButton
        className="min-w-72"
        label={t("oversight.demo.menu")}
        renderTrigger={(open) => (
          <Button size="sm" variant="secondary" onPress={open}>
            <Sliders aria-hidden className="size-4" />
            {/* On a phone the page's name needs the room: the button keeps its name for a screen reader. */}
            <span className="max-sm:sr-only">{t("oversight.demo.menu")}</span>
          </Button>
        )}
      >
        <Dropdown.Section
          selectedKeys={new Set(session.data ? [session.data.official.id] : [])}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const officialId = keys === "all" ? undefined : [...keys][0];
            if (typeof officialId !== "string" || officialId === session.data?.official.id) return;
            demo.signInAs.mutate(
              { officialId },
              { onSuccess: () => navigate("/"), onError: failed },
            );
          }}
        >
          <Header>{t("oversight.demo.signInAs")}</Header>
          {demo.officials.map((o) => {
            const role = td(`oversight.role.${o.role}`, o.role);
            return (
              <Dropdown.Item key={o.id} id={o.id} textValue={`${text(o.name)}, ${role}`}>
                <Dropdown.ItemIndicator />
                <PersonAvatar person={o} />
                <div className="flex min-w-0 flex-col">
                  <Label>{text(o.name)}</Label>
                  <span className="truncate text-xs text-muted">
                    {role} · {text(o.reachLabel)}
                  </span>
                </div>
              </Dropdown.Item>
            );
          })}
        </Dropdown.Section>
        <Separator />
        <Dropdown.Section
          selectedKeys={new Set(currentAuthority ? [currentAuthority] : [])}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const authorityId = keys === "all" ? undefined : [...keys][0];
            if (typeof authorityId !== "string" || authorityId === currentAuthority) return;
            demo.switchAuthority.mutate({ authorityId }, { onError: failed });
          }}
        >
          <Header>{t("oversight.demo.authority")}</Header>
          {demo.authorities.map((a) => (
            <Dropdown.Item key={a.id} id={a.id} textValue={`${a.shortName}, ${text(a.name)}`}>
              <Dropdown.ItemIndicator />
              <div className="flex min-w-0 flex-col">
                <Label>{a.shortName}</Label>
                <span className="truncate text-xs text-muted">{text(a.name)}</span>
              </div>
            </Dropdown.Item>
          ))}
        </Dropdown.Section>
        <LanguageSection separated />
        <Separator />
        <Dropdown.Section
          selectedKeys={new Set(SHOWS.filter((show) => demo.shows?.[show]))}
          selectionMode="multiple"
          onSelectionChange={(keys) => {
            // One press changes one state: find it and tell the fixture.
            for (const show of SHOWS) {
              const on = keys === "all" || keys.has(show);
              if (on === Boolean(demo.shows?.[show])) continue;
              demo.setShow.mutate(
                { show, on },
                { onError: () => notify.error(t("oversight.demo.show.failed")) },
              );
              return;
            }
          }}
        >
          <Header>{t("oversight.demo.show")}</Header>
          {SHOWS.map((show) => (
            <Dropdown.Item key={show} id={show} textValue={t(`oversight.demo.show.${show}`)}>
              <Dropdown.ItemIndicator />
              <Label>{t(`oversight.demo.show.${show}`)}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Section>
        <Separator />
        {/* Whether governed actions are held for approval: on a real server this is always on and
            there is no such call, so the item exists only here, in the demo. */}
        <Dropdown.Section
          selectedKeys={new Set(demo.approvals?.enforced ? ["approvals"] : [])}
          selectionMode="multiple"
          onSelectionChange={(keys) => {
            const on = keys === "all" || keys.has("approvals");
            if (on === Boolean(demo.approvals?.enforced)) return;
            demo.setApprovals.mutate(
              { enforced: on },
              { onError: () => notify.error(t("oversight.demo.show.failed")) },
            );
          }}
        >
          <Dropdown.Item id="approvals" textValue={t("oversight.demo.approvals.label")}>
            <Dropdown.ItemIndicator />
            <Label>{t("oversight.demo.approvals.label")}</Label>
          </Dropdown.Item>
        </Dropdown.Section>
        <Separator />
        <Dropdown.Section>
          <Dropdown.Item
            id="public-register"
            textValue={t("oversight.demo.openRegister")}
            onAction={() => void navigate("/register")}
          >
            <Magnifier aria-hidden className="size-4" />
            <Label>{t("oversight.demo.openRegister")}</Label>
          </Dropdown.Item>
          {session.data?.can.conductInspections ? (
            <Dropdown.Item
              id="inspector-app"
              textValue={t("oversight.demo.openInspectorApp")}
              onAction={() => void navigate("/inspector")}
            >
              <Smartphone aria-hidden className="size-4" />
              <Label>{t("oversight.demo.openInspectorApp")}</Label>
            </Dropdown.Item>
          ) : null}
          <Dropdown.Item
            id="academy-side"
            textValue={t("oversight.demo.openAcademySide")}
            onAction={() => void navigate("/academy-side")}
          >
            <House aria-hidden className="size-4" />
            <Label>{t("oversight.demo.openAcademySide")}</Label>
          </Dropdown.Item>
          <Dropdown.Item
            id="beta-access"
            textValue={t("oversight.demo.openBeta")}
            onAction={() => void navigate("/beta")}
          >
            <Flask aria-hidden className="size-4" />
            <Label>{t("oversight.demo.openBeta")}</Label>
          </Dropdown.Item>
          {session.data?.can.setUpOversight ? (
            <Dropdown.Item
              id="pilot-setup"
              textValue={t("oversight.demo.openPilot")}
              onAction={() => void navigate("/pilot/setup")}
            >
              <ListCheck aria-hidden className="size-4" />
              <Label>{t("oversight.demo.openPilot")}</Label>
            </Dropdown.Item>
          ) : null}
          {session.data?.can.managePlan ? (
            <Dropdown.Item
              id="pricing"
              textValue={t("oversight.demo.openPricing")}
              onAction={() => void navigate("/pricing")}
            >
              <CreditCard aria-hidden className="size-4" />
              <Label>{t("oversight.demo.openPricing")}</Label>
            </Dropdown.Item>
          ) : null}
          <Dropdown.Item
            id="import-api"
            textValue={t("oversight.demo.openImportApi")}
            onAction={() => void navigate("/portal/api")}
          >
            <Code aria-hidden className="size-4" />
            <Label>{t("oversight.demo.openImportApi")}</Label>
          </Dropdown.Item>
          <Dropdown.Item
            id="academy-portal"
            textValue={t("oversight.demo.openPortal")}
            onAction={() => void navigate("/portal")}
          >
            <Briefcase aria-hidden className="size-4" />
            <Label>{t("oversight.demo.openPortal")}</Label>
          </Dropdown.Item>
        </Dropdown.Section>
        <Separator />
        <Dropdown.Section>
          <Dropdown.Item
            id="reset"
            textValue={t("oversight.demo.reset")}
            onAction={() => setResetting(true)}
          >
            <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            <Label>{t("oversight.demo.reset")}</Label>
          </Dropdown.Item>
        </Dropdown.Section>
      </MenuButton>
      <OverlayConfirm
        body={t("oversight.demo.resetConfirm.body")}
        confirmLabel={t("oversight.demo.reset")}
        isOpen={resetting}
        isPending={demo.reset.isPending}
        title={t("oversight.demo.resetConfirm.title")}
        tone="danger"
        onCancel={() => setResetting(false)}
        onConfirm={reset}
      />
    </>
  );
}
