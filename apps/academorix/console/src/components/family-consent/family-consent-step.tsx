import { stableErrorCode, type FamilyConsentStatus } from "@academorix/api";
import { useFamilyConsentStatus, useGiveFamilyConsent } from "@academorix/api/react";
import {
  FAMILY_CONSENT_VERSION,
  FAMILY_CONSENT_WORDING_KEYS,
  familyConsentAnswerMode,
  familyConsentDocumentUrl,
  familyConsentStepMode,
  type FamilyConsentDocumentKind,
} from "@academorix/domain";
import { pendingReviewLine } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { CirclePause, MapPin, Persons } from "@gravity-ui/icons";
import { Button, Card, Checkbox } from "@heroui/react";
import { useState, type ComponentType, type SVGProps } from "react";
import { useNavigate } from "react-router";

import { formatDateIn } from "@/components/dashboard/format";
import { notify, Notice } from "@/components/platform";
import { ExternalLink } from "@/components/platform/external-link";
import { useConsoleSession } from "@/components/console-session/console-session";
import { T, useI18n, useTn } from "@/components/i18n/i18n";

import { familyConsentStepWordKeys } from "./family-consent-model";

/*
 * First-use family consent in the console (owner decision of 27 Nov 2026, FIG-88; HIGH). A member
 * who is a parent or guardian here sees this step before the console opens, on first use and again
 * whenever the consent version changes. It says what is processed and where it is stored and
 * processed, in the catalogue's words (`FAMILY_CONSENT_WORDING_KEYS`, the one source shared with
 * the mobile app), and links the privacy notice, the DPA and its sub-processors of the approved
 * legal documents v1.0. "Agree and
 * continue" records the answer through `useGiveFamilyConsent` (channel `console`) with the version
 * of the words this bundle carries (`FAMILY_CONSENT_VERSION`), never the server's: when the server
 * asks for another version (a tab on an old bundle), the step asks to reload instead of offering
 * Agree. The server decides when the step shows (`blocking`) and what the features may do, never
 * this screen.
 * Until the guardian agrees, video analysis, Academorix AI and wearables stay off for their
 * children (enforced by the server). The step carries no child's name and sends no analytics.
 * Where nobody has signed off the step's translation (legal-fallback.keys), it reads in the approved
 * English with the "translation pending review" line under the header, in the reader's own
 * language (ACA-3029, as every legal-fallback screen, ACA-2987).
 */

const POINTS: readonly {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  title: AcademorixMessageKey;
  body: AcademorixMessageKey;
}[] = [
  {
    icon: Persons,
    title: "familyConsent.point.use.title",
    body: "familyConsent.point.use.body",
  },
  {
    // Lines that say where data is stored or processed: the map pin, then the place in words (the
    // body names it). Never the database icon (it does not say "location"), never the globe (that is
    // the language switcher's) and never a flag (ui.md "Flags", CTO 30 Nov 2026, ACA-2872 r2).
    icon: MapPin,
    title: "familyConsent.point.storage.title",
    body: FAMILY_CONSENT_WORDING_KEYS.storage,
  },
  {
    icon: MapPin,
    title: "familyConsent.point.processing.title",
    body: FAMILY_CONSENT_WORDING_KEYS.processing,
  },
  {
    icon: CirclePause,
    title: "familyConsent.point.until.title",
    body: "familyConsent.point.until.body",
  },
];

const DOCUMENT_LABEL: Record<FamilyConsentDocumentKind, AcademorixMessageKey> = {
  privacy_notice: "familyConsent.document.privacy_notice",
  dpa: "familyConsent.document.dpa",
  sub_processors: "familyConsent.document.sub_processors",
};

export function FamilyConsentStep({
  status,
  onContinue,
}: {
  status: FamilyConsentStatus;
  /** Read-only academy: "Continue for now". */
  onContinue: () => void;
}) {
  const { t, locale, format } = useI18n();
  const tn = useTn();
  const navigate = useNavigate();
  const { signOut } = useConsoleSession();
  const give = useGiveFamilyConsent();
  const status$ = useFamilyConsentStatus();
  const [agreed, setAgreed] = useState(false);
  const mode = familyConsentStepMode(status);
  const again = mode === "again";
  const readOnly = mode === "read_only";
  // The words on screen are this bundle's; a yes to another version would record unseen words.
  const outdated = !readOnly && familyConsentAnswerMode(status.version) === "update";
  // ACA-3029: any of the step's words in the approved English instead of the reader's language.
  const pending = pendingReviewLine(t, [
    ...familyConsentStepWordKeys({ again, readOnly, outdated }),
    ...POINTS.flatMap((p) => [p.title, p.body]),
    ...status.documents.map((d) => DOCUMENT_LABEL[d.kind]),
  ]);

  const submit = () => {
    give.mutate(
      { version: FAMILY_CONSENT_VERSION, channel: "console" },
      {
        // The toast takes a node: the saved line is drawn marked when it falls back (ACA-3020).
        onSuccess: () => notify.success(tn("familyConsent.agree.saved")),
        onError: (e) => {
          notify.apiError(e);
          // The words moved on while the step was open: nothing was recorded; the fresh answer
          // shows the reload notice (this tab carries the older words).
          if (stableErrorCode(e) === "safety_family_consent_version_changed") {
            setAgreed(false);
            void status$.refetch();
          }
        },
      },
    );
  };

  return (
    <main
      className="min-h-dvh bg-background px-4 py-10 sm:py-16"
      aria-labelledby="family-consent-title"
      data-testid="family-consent-step"
    >
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <header className="space-y-2">
          <p className="type-caption text-muted">{tn("familyConsent.step.eyebrow")}</p>
          <h1 className="type-h2" id="family-consent-title">
            {again ? tn("familyConsent.step.titleAgain") : tn("familyConsent.step.title")}
          </h1>
          <p className="type-body text-muted">
            {again ? tn("familyConsent.step.introAgain") : tn("familyConsent.step.intro")}
          </p>
          {pending ? (
            <p className="type-caption text-muted" data-testid="family-consent-pending-review">
              {pending}
            </p>
          ) : null}
        </header>

        {readOnly ? (
          <Notice kind="warning" data-testid="family-consent-read-only">
            {tn("familyConsent.readOnly.body")}
          </Notice>
        ) : null}

        <Card>
          <Card.Content className="gap-5 p-5">
            <ul className="space-y-5">
              {POINTS.map((p) => {
                const Icon = p.icon;
                return (
                  <li key={p.title} className="flex items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground">
                      <Icon aria-hidden className="size-4" />
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      {/* `T` marks a point shown in English inside another language (lang, dir). */}
                      <h2 className="type-body font-semibold">
                        <T k={p.title} />
                      </h2>
                      <p className="type-small text-muted">
                        <T k={p.body} />
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card.Content>
        </Card>

        <section aria-labelledby="family-consent-docs" className="space-y-2">
          <h2 className="type-small font-semibold" id="family-consent-docs">
            {tn("familyConsent.documents")}
          </h2>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {status.documents.map((d) => (
              <li key={d.kind}>
                <ExternalLink
                  className="type-small"
                  data-testid={`family-consent-doc-${d.kind}`}
                  href={familyConsentDocumentUrl(d.path, locale)}
                >
                  {tn(DOCUMENT_LABEL[d.kind])}
                </ExternalLink>
              </li>
            ))}
          </ul>
          <p className="type-caption text-muted">
            {tn("familyConsent.step.version", { version: FAMILY_CONSENT_VERSION })}
          </p>
        </section>

        {readOnly ? (
          <div className="flex flex-wrap gap-2">
            <Button data-testid="family-consent-continue" onPress={onContinue}>
              {tn("familyConsent.readOnly.continue")}
            </Button>
            <SignOut onPress={() => void signOut().then(() => navigate("/signed-out"))} />
          </div>
        ) : outdated ? (
          <div className="space-y-4">
            <Notice
              kind="warning"
              title={tn("familyConsent.outdated.webTitle")}
              data-testid="family-consent-outdated"
            >
              {tn("familyConsent.outdated.webBody")}
            </Notice>
            <div className="flex flex-wrap gap-2">
              <Button data-testid="family-consent-reload" onPress={() => window.location.reload()}>
                {t("console.configGate.reload")}
              </Button>
              <SignOut onPress={() => void signOut().then(() => navigate("/signed-out"))} />
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <Checkbox data-testid="family-consent-agree" isSelected={agreed} onChange={setAgreed}>
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="type-small">{tn("familyConsent.agree.label")}</span>
              </Checkbox.Content>
            </Checkbox>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                aria-describedby={agreed ? undefined : "family-consent-needed"}
                data-testid="family-consent-continue"
                isDisabled={!agreed}
                isPending={give.isPending}
                onPress={submit}
              >
                {give.isPending
                  ? tn("familyConsent.agree.saving")
                  : tn("familyConsent.agree.continue")}
              </Button>
              <SignOut onPress={() => void signOut().then(() => navigate("/signed-out"))} />
            </div>
            {agreed ? null : (
              <p className="sr-only" id="family-consent-needed">
                {tn("familyConsent.agree.needed")}
              </p>
            )}
          </div>
        )}
        {status.given ? (
          <p className="type-caption text-muted">
            {tn("familyConsent.given.on", {
              // In the approved English, an English date (ACA-3020): an Urdu one reorders the line.
              date: t.langOf("familyConsent.given.on")
                ? formatDateIn(status.given.at, t.langOf("familyConsent.given.on"))
                : format.date(status.given.at, "long"),
              version: status.given.version,
            })}
          </p>
        ) : null}
      </div>
    </main>
  );
}

function SignOut({ onPress }: { onPress: () => void }) {
  const { t } = useI18n();
  return (
    <Button data-testid="family-consent-sign-out" variant="ghost" onPress={onPress}>
      {t("console.shell.signOut")}
    </Button>
  );
}
