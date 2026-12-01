import {
  useAthlete,
  useCoachToday,
  useFamily,
  useMyStaffPhoto,
  useMyTeams,
  useSaveAthleteAvatar,
  useSaveMyProfile,
} from "@academorix/api/react";
import { avatarRoleForAny, isStaffRole, type ArrivalStepId, type Id } from "@academorix/domain";
import { useActiveScope } from "@academorix/tenancy";
import { ScopeList } from "@academorix/tenancy/native";
import * as Haptics from "@/src/functions/haptics.function";
import { router, type Href } from "expo-router";
import { Button, ListGroup } from "heroui-native";
import {
  BadgeCheck,
  CalendarCheck,
  ClipboardCheck,
  CircleCheck,
  DoorOpen,
  FileText,
  HeartPulse,
  QrCode,
  ShieldCheck,
  Smile,
  Target,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { isAdultAthlete } from "@/src/components/onboarding/adult-athlete-model";
import { AttachPhone } from "@/src/components/onboarding/attach-phone";
import {
  characterRenderer,
  useCharacterOptions,
} from "@/src/components/onboarding/character-options";
import { CharacterStepView } from "@/src/components/onboarding/character-step";
import { CoachAvailability } from "@/src/components/onboarding/coach-availability";
import { PermissionPrimer } from "@/src/components/onboarding/permission-primer";
import { StepShell, type Nav, type StepCtx } from "@/src/components/onboarding/journey-frame";
import { QrScanner } from "@/src/components/safety/qr-scanner";
import { Avatar } from "@/src/components/ui/avatar";
import { FormField } from "@/src/components/ui/form-field";
import { Icon } from "@/src/components/ui/icon";
import { LinkCard } from "@/src/components/ui/link-card";
import { NavRow } from "@/src/components/ui/nav-row";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { Face } from "@/src/components/ui/staff-avatar";
import { FootbarCard } from "@/src/components/wearables/footbar-card";
import { CHARACTER_PICKER_AVAILABLE } from "@/src/functions/character-art.function";
import { characterWrite, pickedCharacter } from "@/src/functions/character-pack.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useRouteOn } from "@/src/functions/modules.function";
import { programmeOf } from "@/src/functions/programme.function";
import { useSession } from "@/src/components/session/session";

/*
 * The arrival journey's steps (spec 057 §6.3, V.35–V.39), rendered inside the shared journey
 * frame by `src/app/onboarding.tsx?journey=arrival`. Which steps a member gets is the server's answer
 * (`summary.arrival.steps`). Each step points at the existing screens; every screen still asks
 * the server what the member may see or change, so nothing here grants or recomputes access.
 *
 * The children step has two pages: confirm each child, then pick each child's ready-made
 * character (`CharacterStepView`, one child at a time; it says so while the image pack is not in the
 * app, and Continue always moves on). The profile step sets the member's preferred name (`PATCH /identity/me/profile`) and attaches a
 * verified phone (`AttachPhone`); staff also get a row to their official photo (`/official-photo`,
 * optional, never blocks Continue). The roster step sets the coach's weekly availability
 * (`CoachAvailability`); the front-desk step has a practice scan that writes nothing.
 */

export function ArrivalStep({ step, ctx, nav }: { step: ArrivalStepId; ctx: StepCtx; nav: Nav }) {
  const body =
    step === "profile" ? (
      <ProfileStep ctx={ctx} nav={nav} />
    ) : step === "children" ? (
      <ChildrenStep ctx={ctx} nav={nav} />
    ) : step === "athlete" ? (
      <AthleteStep ctx={ctx} nav={nav} />
    ) : step === "roster" ? (
      <RosterStep ctx={ctx} nav={nav} />
    ) : (
      <FrontDeskStep ctx={ctx} nav={nav} />
    );
  return (
    <View className="flex-1" testID={`arrival.step.${step}`}>
      {body}
    </View>
  );
}

/** A row that opens an existing screen. */
function LinkRow({
  icon,
  title,
  description,
  href,
  testID,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  href: Href;
  testID?: string;
}) {
  return (
    <NavRow
      testID={testID}
      title={title}
      description={description}
      labelJoin="period"
      leading={<Icon as={icon} size={22} color="accent" />}
      chevron="heroui"
      onPress={() => {
        void Haptics.selectionAsync();
        router.push(href);
      }}
    />
  );
}

const Note = ({ children }: { children: string }) => (
  <Text className="px-1 font-body text-sm text-muted">{children}</Text>
);

const contactHref: Href = { pathname: "/help/contact", params: { route: "/onboarding" } };

// --- profile (V.35) ---------------------------------------------------------------------------

function ProfileStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const { t } = useI18n();
  const { me } = useSession();
  const save = useSaveMyProfile();
  const guardian = me?.grants.some((g) => g.role === "parent_guardian") ?? false;
  // Staff official photo: asked only for a member with a staff grant; shown when the server says
  // they may add one here (`eligible`). A guardian-only member never sees the row.
  const staffGrant = me?.grants.some((g) => isStaffRole(g.role)) ?? false;
  const officialPhoto = useMyStaffPhoto(staffGrant);
  const [preferred, setPreferred] = useState(me?.user.preferredName ?? "");
  // A number attached in this step (the session's `me` reloads on the next launch).
  const [attached, setAttached] = useState<string | null>(null);
  if (!me) return null;
  const u = me.user;
  const phone = u.phone ?? attached;
  const continueStep = async () => {
    const next = preferred.trim() || null;
    // Only a change is written. A fresh key per attempt: an edited name after a failure must not
    // replay the first answer.
    if (next !== (u.preferredName ?? null)) await save.mutateAsync({ preferredName: next });
    await ctx.complete({ reviewed: true, preferredName: next !== null, phone: phone !== null });
  };
  return (
    <StepShell
      nav={nav}
      illustration="primer-profile"
      title={t("mobile.arrival.profile.title")}
      subtitle={t("mobile.arrival.profile.subtitle")}
      onContinue={continueStep}
    >
      <View
        testID="arrival.profile.card"
        className="flex-row items-center gap-4 rounded-lg border border-border bg-surface p-4"
        accessible
        accessibilityLabel={t("mobile.arrival.profile.a11y", {
          name: `${u.firstName} ${u.lastName}`,
          email: u.email,
          phone: phone ?? t("mobile.arrival.profile.noPhone"),
        })}
      >
        <Avatar
          role={avatarRoleForAny(me.grants.map((g) => g.role))}
          firstName={u.firstName}
          lastName={u.lastName}
          photoUrl={u.avatarUrl}
          seed={u.id}
          avatar={u.avatar}
          size="lg"
        />
        <View className="flex-1 gap-0.5">
          <Text className="font-body-semibold text-base text-foreground">
            {u.firstName} {u.lastName}
          </Text>
          <Text className="font-body text-sm text-muted">{u.email}</Text>
          <Text className="font-body text-sm text-muted">
            {phone ?? t("mobile.arrival.profile.noPhone")}
          </Text>
        </View>
      </View>
      {phone ? null : <AttachPhone onAttached={setAttached} />}
      <FormField
        label={t("mobile.arrival.profile.preferred")}
        labelClassName="font-body-semibold"
        testID="arrival.profile.preferred"
        value={preferred}
        onChangeText={setPreferred}
        placeholder={u.firstName}
        description={t("mobile.arrival.profile.preferredHint")}
        descriptionClassName="font-body text-xs text-muted"
        accessibilityLabel={t("mobile.arrival.profile.preferred")}
        inputClassName="font-body"
        inputProps={{
          maxLength: 60,
          autoComplete: "nickname",
          textContentType: "nickname",
          accessibilityHint: t("mobile.arrival.profile.preferredHint"),
        }}
      />
      <Note>{t("mobile.arrival.profile.managed")}</Note>
      <ListGroup className="rounded-md">
        <LinkRow
          icon={UserCheck}
          title={t("mobile.arrival.profile.fix")}
          description={t("mobile.arrival.profile.fixHint")}
          href={contactHref}
        />
      </ListGroup>
      {/* The drawn character (never a photo): a member's own; a staff-only member has the official photo. */}
      {!staffGrant || guardian ? (
        <ListGroup className="rounded-md">
          <LinkRow
            testID="arrival.profile.character"
            icon={Smile}
            title={t("mobile.arrival.profile.character")}
            description={t("mobile.arrival.profile.characterHint")}
            href="/avatar"
          />
        </ListGroup>
      ) : null}
      {staffGrant && officialPhoto.data?.eligible ? (
        <ListGroup className="rounded-md">
          <LinkRow
            testID="arrival.profile.officialPhoto"
            icon={BadgeCheck}
            title={t("mobile.arrival.profile.officialPhoto")}
            description={t("mobile.arrival.profile.officialPhotoHint")}
            href="/official-photo"
          />
        </ListGroup>
      ) : null}
      {guardian ? <Note>{t("mobile.arrival.profile.emergency")}</Note> : null}
    </StepShell>
  );
}

// --- children (V.36, guardian) ----------------------------------------------------------------

function ChildrenStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const { t } = useI18n();
  const family = useFamily();
  const save = useSaveAthleteAvatar();
  const options = useCharacterOptions();
  const [confirmed, setConfirmed] = useState<readonly string[]>([]);
  const [page, setPage] = useState<"confirm" | "characters">("confirm");
  const children = family.data?.children ?? [];
  const complete = () => ctx.complete({ children: children.length, confirmed: confirmed.length });
  if (page === "characters")
    return (
      <CharacterStepView
        nav={{ ...nav, back: () => setPage("confirm") }}
        available={CHARACTER_PICKER_AVAILABLE}
        loading={family.isPending}
        people={children.map((c) => ({
          id: c.athlete.id,
          firstName: c.athlete.firstName,
          lastName: c.athlete.lastName,
          programme: c.enrollments[0]?.team.sportKey ?? null,
          character: pickedCharacter(c.athlete.avatar),
        }))}
        options={options}
        renderCharacter={characterRenderer()}
        onSave={async (id, key) => {
          await save.mutateAsync({
            athleteId: id as Id<"athlete">,
            avatar: characterWrite(pickedCharacter({ character: key })),
          });
        }}
        onContinue={complete}
      />
    );
  return (
    <StepShell
      nav={nav}
      illustration="primer-children"
      title={t("mobile.arrival.children.title")}
      subtitle={t("mobile.arrival.children.subtitle")}
      onContinue={async () => {
        // With children, the next page picks their characters; without, the step is done.
        if (children.length > 0) setPage("characters");
        else await complete();
      }}
    >
      {family.isPending ? null : children.length === 0 ? (
        <Note>{t("mobile.arrival.children.none")}</Note>
      ) : (
        children.map((c) => {
          const a = c.athlete;
          const params = { athleteId: a.id };
          const ok = confirmed.includes(a.id);
          const teams = c.enrollments.map((e) => e.team.name).join(" · ");
          const first = c.enrollments[0];
          return (
            <View key={a.id} className="gap-3">
              <StripeRow
                testID={`arrival.children.row.${a.id}`}
                programme={first ? programmeOf(first.team.sportKey) : undefined}
                title={`${a.firstName} ${a.lastName}`}
                subtitle={`${t("mobile.arrival.children.age", { age: c.age })}${teams ? ` · ${teams}` : ""}`}
                leading={
                  <Face
                    kind="athlete"
                    size="base"
                    firstName={a.firstName}
                    lastName={a.lastName}
                    seed={a.id}
                    avatar={a.avatar}
                    sportKey={first?.team.sportKey}
                  />
                }
              />
              {ok ? (
                <View className="flex-row items-center gap-2 px-1" accessibilityLiveRegion="polite">
                  <Icon as={UserCheck} size={18} color="success" />
                  <Text className="font-body text-sm text-foreground">
                    {t("mobile.arrival.children.confirmed")}
                  </Text>
                </View>
              ) : (
                <View className="flex-row gap-2">
                  <Button
                    className="flex-1"
                    size="md"
                    variant="secondary"
                    testID={`arrival.children.mine.${a.id}`}
                    accessibilityLabel={t("mobile.arrival.children.mineA11y", {
                      name: a.firstName,
                    })}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setConfirmed((x) => [...x, a.id]);
                    }}
                  >
                    <Button.Label className="font-body-semibold">
                      {t("mobile.arrival.children.mine")}
                    </Button.Label>
                  </Button>
                  <Button
                    className="flex-1"
                    size="md"
                    variant="ghost"
                    accessibilityLabel={t("mobile.arrival.children.wrongA11y", {
                      name: a.firstName,
                    })}
                    onPress={() => router.push(contactHref)}
                  >
                    <Button.Label className="font-body-semibold">
                      {t("mobile.arrival.children.wrong")}
                    </Button.Label>
                  </Button>
                </View>
              )}
              <ListGroup className="rounded-md">
                <LinkRow
                  testID={`arrival.children.character.${a.id}`}
                  icon={Smile}
                  title={t("mobile.arrival.children.character", { name: a.firstName })}
                  description={t("mobile.arrival.children.characterHint")}
                  href={{ pathname: "/avatar", params }}
                />
                <LinkRow
                  icon={HeartPulse}
                  title={t("mobile.arrival.children.medical")}
                  description={t("mobile.arrival.children.medicalHint")}
                  href={{ pathname: "/safety/medical/[athleteId]", params }}
                />
                <LinkRow
                  icon={Users}
                  title={t("mobile.arrival.children.pickup")}
                  description={t("mobile.arrival.children.pickupHint")}
                  href={{ pathname: "/safety/pickup/[athleteId]", params }}
                />
                <LinkRow
                  icon={ShieldCheck}
                  title={t("mobile.arrival.children.consents")}
                  href={{ pathname: "/safety/consents/[athleteId]", params }}
                />
                <LinkRow
                  icon={FileText}
                  title={t("mobile.arrival.children.documents")}
                  description={t("mobile.arrival.children.documentsHint")}
                  href="/documents"
                />
              </ListGroup>
            </View>
          );
        })
      )}
    </StepShell>
  );
}

// --- athlete (V.38) -------------------------------------------------------------------------

function AthleteStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const id = useSession().me?.athleteId ?? null;
  return id ? (
    <OwnAthleteStep id={id} ctx={ctx} nav={nav} />
  ) : (
    <AthleteBody id={null} adult={false} ctx={ctx} nav={nav} />
  );
}

function OwnAthleteStep({ id, ctx, nav }: { id: Id<"athlete">; ctx: StepCtx; nav: Nav }) {
  // The athlete's own record decides; until it loads, stay minor-safe.
  const dob = useAthlete(id).data?.athlete.dateOfBirth;
  // Age is a whole-years question: the moment this step opened is as good as any render's.
  const [now] = useState(() => new Date());
  return <AthleteBody id={id} adult={isAdultAthlete(dob, now)} ctx={ctx} nav={nav} />;
}

function AthleteBody({
  id,
  adult,
  ctx,
  nav,
}: {
  id: Id<"athlete"> | null;
  adult: boolean;
  ctx: StepCtx;
  nav: Nav;
}) {
  const { t } = useI18n();
  return (
    <StepShell
      nav={nav}
      illustration="primer-profile"
      title={t(adult ? "mobile.arrival.athlete.adultTitle" : "mobile.arrival.athlete.minorTitle")}
      subtitle={t(
        adult ? "mobile.arrival.athlete.adultSubtitle" : "mobile.arrival.athlete.minorSubtitle",
      )}
      onContinue={() => ctx.complete({ adult })}
    >
      {adult && id ? (
        <>
          <ListGroup className="rounded-md">
            <LinkRow
              icon={Target}
              title={t("mobile.arrival.athlete.goals")}
              description={t("mobile.arrival.athlete.goalsHint")}
              href="/athlete/goals"
            />
          </ListGroup>
          {/* The server decides whether a wearable can be connected (canConnect / blockedReason). */}
          <FootbarCard athleteId={id} primary={false} />
        </>
      ) : (
        <View className="gap-3">
          {(["guardian", "readOnly", "messages"] as const).map((k) => (
            <View key={k} className="flex-row gap-3 px-1">
              <Icon as={ShieldCheck} size={20} color="muted" />
              <Text className="flex-1 font-body text-base text-foreground">
                {t(`mobile.arrival.athlete.minor.${k}`)}
              </Text>
            </View>
          ))}
        </View>
      )}
    </StepShell>
  );
}

// --- roster (V.37, coach) -------------------------------------------------------------------

function RosterStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const { t } = useI18n();
  const teams = useMyTeams();
  const today = useCoachToday();
  const first = today.data?.attendanceDue[0] ?? today.data?.today[0] ?? null;
  return (
    <StepShell
      nav={nav}
      illustration="team-pennant"
      title={t("mobile.arrival.roster.title")}
      subtitle={t("mobile.arrival.roster.subtitle")}
      onContinue={() => ctx.complete({ teams: teams.data?.length ?? 0 })}
    >
      {teams.data?.length ? (
        <View className="gap-2">
          {teams.data.map((s) => (
            <LinkCard
              key={s.team.id}
              testID={`arrival.roster.team.${s.team.id}`}
              stripe
              programme={programmeOf(s.team.sportKey)}
              title={s.team.name}
              description={t("mobile.arrival.roster.teamLine", {
                count: s.athleteCount,
                branch: s.branchName,
              })}
              leading={<Icon as={Users} size={22} color="muted" />}
              onPress={() => {
                void Haptics.selectionAsync();
                router.push({ pathname: "/teams/[id]", params: { id: s.team.id } });
              }}
            />
          ))}
        </View>
      ) : teams.isPending ? null : (
        <Note>{t("mobile.arrival.roster.none")}</Note>
      )}
      <View className="flex-row gap-3 px-1">
        <Icon as={HeartPulse} size={20} color="muted" />
        <Text className="flex-1 font-body text-sm text-muted">
          {t("mobile.arrival.roster.medical")}
        </Text>
      </View>
      <ListGroup className="rounded-md">
        <LinkRow
          icon={ClipboardCheck}
          title={t("mobile.arrival.roster.attendance")}
          description={t("mobile.arrival.roster.attendanceHint")}
          href={
            first
              ? { pathname: "/attendance/[eventId]", params: { eventId: first.event.id } }
              : "/coach/schedule"
          }
        />
        <LinkRow
          icon={CalendarCheck}
          title={t("mobile.arrival.roster.schedule")}
          href="/coach/schedule"
        />
      </ListGroup>
      <CoachAvailability />
    </StepShell>
  );
}

// --- front desk (V.39) ----------------------------------------------------------------------

function FrontDeskStep({ ctx, nav }: { ctx: StepCtx; nav: Nav }) {
  const { t } = useI18n();
  const { multiScope } = useActiveScope();
  const deskOn = useRouteOn("/front-desk");
  return (
    <StepShell
      nav={nav}
      illustration="primer-kiosk"
      title={t("mobile.arrival.frontDesk.title")}
      subtitle={t("mobile.arrival.frontDesk.subtitle")}
      onContinue={() => ctx.complete({ multiScope })}
    >
      {multiScope ? (
        <View className="gap-2">
          <Text className="px-1 font-body-semibold text-sm text-muted">
            {t("mobile.arrival.frontDesk.branch")}
          </Text>
          <ScopeList onPicked={() => void Haptics.selectionAsync()} />
        </View>
      ) : null}
      <PermissionPrimer kind="camera" />
      <PracticeScan />
      <View className="gap-3">
        {(["checkIn", "live", "codes"] as const).map((k) => (
          <View key={k} className="flex-row gap-3 px-1">
            <Icon as={DoorOpen} size={20} color="muted" />
            <Text className="flex-1 font-body text-base text-foreground">
              {t(`mobile.arrival.frontDesk.kiosk.${k}`)}
            </Text>
          </View>
        ))}
      </View>
      {deskOn ? (
        <ListGroup className="rounded-md">
          <LinkRow
            icon={DoorOpen}
            title={t("mobile.arrival.frontDesk.open")}
            description={t("mobile.arrival.frontDesk.openHint")}
            href="/front-desk"
          />
        </ListGroup>
      ) : null}
    </StepShell>
  );
}

/**
 * A practice scan (V.39): the real scanner, any QR accepted, and nothing is sent or recorded —
 * it only shows that the camera reads codes. The scanned text is never shown or kept.
 */
function PracticeScan() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <View className="gap-2" testID="arrival.frontDesk.practice">
      <Button
        size="md"
        variant="secondary"
        testID="arrival.frontDesk.practice.start"
        accessibilityLabel={t("mobile.arrival.frontDesk.practice.start")}
        accessibilityHint={t("mobile.arrival.frontDesk.practice.hint")}
        onPress={() => {
          void Haptics.selectionAsync();
          setOpen(true);
        }}
      >
        <Icon as={QrCode} size={18} color="accent" />
        <Button.Label className="font-body-semibold">
          {t("mobile.arrival.frontDesk.practice.start")}
        </Button.Label>
      </Button>
      <Note>{t("mobile.arrival.frontDesk.practice.hint")}</Note>
      {done ? (
        <View className="flex-row items-center gap-2 px-1" accessibilityLiveRegion="polite">
          <Icon as={CircleCheck} size={18} color="success" />
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("mobile.arrival.frontDesk.practice.done")}
          </Text>
        </View>
      ) : null}
      <QrScanner
        visible={open}
        onClose={() => setOpen(false)}
        parse={(data) => (data.trim() ? "ok" : null)}
        pointText={t("mobile.arrival.frontDesk.practice.point")}
        onCode={() => {
          setOpen(false);
          setDone(true);
        }}
      />
    </View>
  );
}
