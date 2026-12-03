/*
 * StaffIdPanel: the body of the staff ID sheet, every state as props (MobileWalletTickets 7 to 9:
 * the ID card, the gate display, no official photo yet, the ID that does not work, unavailable).
 * No hooks, no data: a caller (none is mounted yet, the server has no staff ID kind, gate code or
 * role read for it) passes the facts and the photo in.
 *
 * Opens with a tone pool; the blocks arrive in order. The card and the gate display switch with a
 * segment, offered only when the caller gives a gate code and the ID works (`gateOffered`). With no
 * approved photo the card shows the character and a secondary button to add the official photo
 * (`onAddPhoto`, the existing Official photo sheet) when the caller gives one. No accent action:
 * the ID is something to show, not to press.
 */
import { Button } from "heroui-native";
import { Camera } from "lucide-react-native";
import { useState } from "react";
import { Text } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { SegmentedControl } from "@/src/components/ui/segmented-control";
import { useI18n } from "@/src/components/i18n/i18n";

import { StaffIdCard } from "./me-id-card";
import { StaffIdGate } from "./me-id-gate";
import {
  gateOffered,
  STAFF_ID_STOPPED_KEY,
  type StaffIdFacts,
  type StaffIdPhoto,
} from "./me-id-model";

type IdView = "card" | "gate";

export type StaffIdPanelState =
  /** The ID, with whatever the caller has. */
  | {
      kind: "ready";
      facts: StaffIdFacts;
      photo: StaffIdPhoto;
      /** The approved photo's signed link (memory only), or null. */
      approvedUrl: string | null;
      /** The gate code and its characters, when the server gave one. */
      gate?: { code: string; shortCode?: string | null };
    }
  /** The server has no staff ID for this academy. */
  | { kind: "unavailable" };

export function StaffIdPanel({
  state,
  onAddPhoto,
}: {
  state: StaffIdPanelState;
  /** Opens the Official photo sheet; leave out where there is nothing to open. */
  onAddPhoto?: () => void;
}) {
  const { t } = useI18n();
  const [view, setView] = useState<IdView>("card");
  if (state.kind === "unavailable")
    return (
      <Empty
        testID="staffId.unavailable"
        illustration="empty-inbox"
        title={t("mobile.staffId.unavailable.title")}
        description={t("mobile.staffId.unavailable.body")}
      />
    );
  const { facts, photo, approvedUrl, gate } = state;
  const showGate = !!gate && gateOffered(facts.status, gate.code);
  return (
    <>
      <ToneGlow height={240} testID="staffId.glow" />
      <Rise index={0}>
        <SheetHeader
          title={t("mobile.staffId.header")}
          subtitle={t("mobile.staffId.sheetSubtitle", { academy: facts.academyName })}
        />
      </Rise>
      <Rise index={1} className="gap-3">
        {showGate && view === "gate" && gate ? (
          <StaffIdGate
            testID="staffId.gate"
            facts={facts}
            approvedUrl={photo === "approved" ? approvedUrl : null}
            code={gate.code}
            shortCode={gate.shortCode ?? null}
          />
        ) : (
          <StaffIdCard
            testID="staffId.card"
            facts={facts}
            approvedUrl={approvedUrl}
            photo={photo}
          />
        )}
        {showGate ? (
          <SegmentedControl<IdView>
            testID="staffId.view"
            label={t("mobile.staffId.view.a11y")}
            selectedKey={view}
            onSelectionChange={setView}
            items={[
              { id: "card", label: t("mobile.staffId.view.card"), testID: "staffId.view.card" },
              { id: "gate", label: t("mobile.staffId.view.gate"), testID: "staffId.view.gate" },
            ]}
          />
        ) : null}
      </Rise>
      {facts.status === "active" ? null : (
        <Rise index={2}>
          <Card className="gap-1">
            <Text testID="staffId.stopped" className="font-body text-sm text-foreground">
              {t(STAFF_ID_STOPPED_KEY[facts.status])}
            </Text>
          </Card>
        </Rise>
      )}
      {photo === "approved" ? null : (
        <Rise index={3}>
          <Section title={t("mobile.staffId.photo.title")} pictogram="coach">
            <Card className="gap-3">
              <Text className="font-body text-sm text-foreground">
                {photo === "waiting"
                  ? t("mobile.staffId.photo.waitingBody")
                  : t("mobile.staffId.photo.noneBody")}
              </Text>
              {onAddPhoto ? (
                <Button
                  variant="secondary"
                  testID="staffId.photo.add"
                  onPress={onAddPhoto}
                  accessibilityLabel={t("mobile.staffId.photo.addA11y")}
                  className="min-h-11"
                >
                  <Icon as={Camera} size={18} />
                  <Button.Label className="font-body-semibold">
                    {photo === "waiting"
                      ? t("mobile.staffId.photo.open")
                      : t("mobile.staffId.photo.add")}
                  </Button.Label>
                </Button>
              ) : null}
            </Card>
          </Section>
        </Rise>
      )}
      <Rise index={4}>
        <Section title={t("mobile.staffId.carries.title")} pictogram="guardian">
          <Card className="gap-2">
            <Text className="font-body text-sm text-foreground">
              {t("mobile.staffId.carries.list")}
            </Text>
            <Text className="font-body text-sm text-muted">
              {t("mobile.staffId.carries.never")}
            </Text>
          </Card>
        </Section>
      </Rise>
    </>
  );
}
