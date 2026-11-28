import { ArrowRight } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useNavigate } from "react-router";

import { useI18n } from "@/lib/i18n";

import { useStepCopy } from "./step-copy";
import { SetupProgressBar } from "./setup-checklist";
import { useSetup } from "./use-setup";

/*
 * Home before go-live (R1-45): the checklist's state above the role home, only while the academy
 * is in set-up mode and only for people who manage it. The role homes' layouts are not touched;
 * this sits in front of them. Whether it is there is the role home's boot's answer (`setupActive`,
 * decided once before the header paints, so it never pushes the page down); it is gone on the
 * next visit after the server says the academy is live. Its progress follows the read live.
 */
export function HomeSetupCard() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const copy = useStepCopy();
  const { progress, next } = useSetup();
  return (
    <Card className="mb-6" data-testid="home-setup-card">
      <Card.Header>
        <Card.Title>{t("console.setup.home.title")}</Card.Title>
        <Card.Description>{t("console.setup.home.description")}</Card.Description>
      </Card.Header>
      <Card.Content className="space-y-3">
        <SetupProgressBar progress={progress} />
        {next ? (
          <p className="type-small">
            <span className="text-muted">{t("console.setup.guide.next")} </span>
            <span className="font-semibold">{copy(next).title}</span>
          </p>
        ) : null}
      </Card.Content>
      <Card.Footer className="flex flex-wrap gap-2">
        {next ? (
          <Button variant="primary" onPress={() => void navigate(next.link)}>
            {t("console.setup.guide.continue")}
            <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
        ) : null}
        <Button variant="secondary" onPress={() => void navigate("/setup/go-live")}>
          {t("console.setup.strip.action")}
        </Button>
      </Card.Footer>
    </Card>
  );
}
