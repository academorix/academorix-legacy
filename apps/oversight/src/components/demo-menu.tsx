import { useDemo, useSession, useSignOut } from "@academorix/oversight-api/react";
import {
  ArrowRightFromSquare,
  ArrowRotateLeft,
  Briefcase,
  Magnifier,
  Sliders,
} from "@gravity-ui/icons";
import { Button, Dropdown, Header, Label, Separator } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { OverlayConfirm } from "@/components/overlay";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";

/*
 * The demo menu: sign in as another sample official (so the role-based hiding shows), show the
 * sample world as the other invented authority (white label and jurisdiction), open the two
 * public surfaces (the register and the academy portal), start the demo again (after a yes: it
 * throws away what the demo changed), sign out. It exists only while the session comes from the fixture adapter; on a real
 * server `useDemo().available` is false and this renders the sign-out button alone.
 */
export function DemoMenu() {
  const { t, td, text } = useI18n();
  const navigate = useNavigate();
  const demo = useDemo();
  const session = useSession();
  const { signOut } = useSignOut();
  const [resetting, setResetting] = useState(false);

  const leave = () => void signOut().then(() => navigate("/"));

  if (!demo.available) {
    return (
      <Button
        aria-label={t("oversight.shell.signOut")}
        isIconOnly
        size="sm"
        variant="ghost"
        onPress={leave}
      >
        <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
    );
  }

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
      <Dropdown>
        <Button size="sm" variant="secondary">
          <Sliders aria-hidden className="size-4" />
          {/* On a phone the page's name needs the room: the button keeps its name for a screen reader. */}
          <span className="max-sm:sr-only">{t("oversight.demo.menu")}</span>
        </Button>
        <Dropdown.Popover className="min-w-72" placement="bottom end">
          <Dropdown.Menu aria-label={t("oversight.demo.menu")}>
            <Dropdown.Section
              selectedKeys={new Set(session.data ? [session.data.official.id] : [])}
              selectionMode="single"
              onSelectionChange={(keys) => {
                const officialId = keys === "all" ? undefined : [...keys][0];
                if (typeof officialId !== "string" || officialId === session.data?.official.id)
                  return;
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
              <Dropdown.Item
                id="sign-out"
                textValue={t("oversight.shell.signOut")}
                onAction={leave}
              >
                <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                <Label>{t("oversight.shell.signOut")}</Label>
              </Dropdown.Item>
            </Dropdown.Section>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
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
