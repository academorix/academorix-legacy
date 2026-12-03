import { useQueryClient } from "@tanstack/react-query";
import { avatarRoleForAny } from "@academorix/domain";
import { aiNotForRole } from "@academorix/api";
import {
  useAssistantAvailability,
  useFlag,
  useMyStaffPhoto,
  useMyWebsiteProfile,
  useTenantContext,
} from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { router, usePathname } from "expo-router";
import { Button, LinkButton, ListGroup, Skeleton } from "heroui-native";
import {
  ArrowLeftRight,
  BadgeCheck,
  ChevronRight,
  Globe,
  LifeBuoy,
  LogOut,
  Megaphone,
  Settings,
  UsersRound,
  Video,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { Crest } from "@/src/components/brand/crest";
import { CareLinks } from "@/src/components/care/care-links";
import { AcademySetupCard, SampleDataBanner } from "@/src/components/onboarding/onboarding-cards";
import { CampaignsCard } from "@/src/components/marketing/campaigns-card";

import { AiNotForRole } from "@/src/components/ui/ai-not-for-role";
import { Avatar } from "@/src/components/ui/avatar";
import { Icon } from "@/src/components/ui/icon";
import { NavRow } from "@/src/components/ui/nav-row";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Notice } from "@/src/components/ui/notice";
import { Pill } from "@/src/components/ui/pill";
import { Screen } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useT } from "@/src/components/i18n/i18n";
import { useLeaveGuard } from "@/src/functions/leave-guard.function";
import { useModuleOn } from "@/src/functions/modules.function";
import { PERSONAS } from "@/src/functions/persona.function";
import { useSignedIn } from "@/src/components/session/session";
import { isStaffPersona, staffPhotoPill } from "@/src/functions/staff-photo.function";

/**
 * The "Me" tab body shared by every persona (S2): profile, academy, switcher, links, sign out.
 * The family's "Family" tab passes its household (children, guardians) as `household`.
 */
export function MeScreen({
  household,
  lead,
  householdFirst = false,
  face,
  afterProfile,
}: {
  household?: ReactNode;
  /** Rendered first inside the screen (the Family tab's tone pool and poster). */
  lead?: ReactNode;
  /** Put the household straight after `lead`, above the profile block (the Family tab). */
  householdFirst?: boolean;
  /** The profile block's picture, where the persona has a better one than the member avatar (the athlete's own character on the programme tile). */
  face?: ReactNode;
  /** Rendered right after the profile block and the official-photo row (the staff Me tab's own sections). */
  afterProfile?: ReactNode;
} = {}) {
  const { me, persona, signOut } = useSignedIn();
  const tenant = useTenantContext();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const t = useT();
  const online = useIsOnline();
  const pathname = usePathname();
  const leaveGuard = useLeaveGuard();
  // Community is off in production until the module is switched on: with the flag off, no entry.
  const communityOn = useModuleOn("community");
  // A phone on a tripod (ACA-2830): "Camera" for coaches and staff while the academy's cameras are switched on (both
  // switches are the server's answer); the code from the console is what makes the phone a camera.
  const camerasOn = useFlag("venue.cameras") === true;
  const camerasAvailable = useFlag("venue.cameras.available") === true;
  const showCamera =
    camerasOn && camerasAvailable && (persona === "coach" || isStaffPersona(persona));
  const membership = me.memberships.find((m) => m.tenant.id === me.activeTenantId);
  // Never a skeleton for ever: the active membership, else the first one, stands in while the
  // academy's own read is out; with neither and a read that is not coming, a Notice says so.
  const academy = tenant.data?.tenant ?? membership?.tenant ?? null;
  const academyFailed = !academy && (tenant.isError || tenant.fetchStatus === "idle");
  // Staff official photo (2026-11-14): only in a staff persona, and only when the server says
  // the member holds a staff role here (`eligible`). Families and athletes never see a slot.
  const staff = isStaffPersona(persona);
  const mine = useMyStaffPhoto(staff);
  const official = staff && mine.data?.eligible ? mine.data : null;
  const officialPill = official ? staffPhotoPill(official) : null;
  // Website profile (board CoachConsent): only for a staff member of this academy (the server
  // answers not_found for anyone else, and the row stays hidden).
  const website = useMyWebsiteProfile(staff).data;
  // Board AssistantPhoneStates (ACA-3880): an athlete under 18 (and medical or safeguarding staff) reads
  // "Academorix AI is not available for this role" on Me, from the server's availability answer only.
  const noAiForRole = aiNotForRole(useAssistantAvailability().data);

  const doSignOut = () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void signOut().then(
      () => toast.show({ label: t("mobile.me.signedOut") }),
      (e: unknown) =>
        toastFailure(toast, t("mobile.me.signOutFailed"), e, {
          fallback: t("mobile.feedback.wentWrong"),
        }),
    );
  };

  const confirmSignOut = () => {
    // Unsent offline entries: the queue warning is the confirmation (spec 054 11.6).
    if (leaveGuard.unsent > 0) {
      void leaveGuard.confirmLeave().then((ok) => ok && doSignOut());
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("mobile.me.signOutTitle"), t("mobile.me.signOutBody"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("mobile.me.signOut"), style: "destructive", onPress: doSignOut },
    ]);
  };

  return (
    <Screen onRefresh={() => queryClient.refetchQueries({ type: "active" })}>
      {lead}
      {householdFirst ? household : null}
      <View
        accessible
        accessibilityLabel={t("mobile.me.profileA11y", {
          name: `${me.user.firstName} ${me.user.lastName}`,
          email: me.user.email,
          persona: t(PERSONAS[persona].labelKey),
        })}
        className="items-center gap-3 pt-2"
      >
        {face ?? (
          <Avatar
            role={avatarRoleForAny(me.grants.map((g) => g.role))}
            firstName={me.user.firstName}
            lastName={me.user.lastName}
            // A staff persona shows the approved official photo or the character (round either
            // way), never the sign-in picture; other personas keep what they had.
            photoUrl={staff ? official?.approved?.url : me.user.avatarUrl}
            verified={!!official?.approved}
            photoCachePolicy={official?.approved ? "memory" : undefined}
            shape={staff ? "circle" : undefined}
            size="xl"
            seed={me.user.id}
            avatar={me.user.avatar}
          />
        )}
        <View className="items-center gap-1">
          <Text className="font-heading-semibold text-2xl text-foreground">
            {me.user.firstName} {me.user.lastName}
          </Text>
          <Text className="font-body text-sm text-muted">{me.user.email}</Text>
        </View>
        <View className="flex-row flex-wrap justify-center gap-2">
          <Pill label={t(PERSONAS[persona].labelKey)} tone="accent" />
          {me.user.verifiedIdentity?.verified ? (
            <Pill label={t("mobile.me.uaePassVerified")} tone="success" />
          ) : null}
        </View>
      </View>
      <View className="items-center">
        <Button
          size="sm"
          variant="secondary"
          className="min-h-11"
          testID="me.changeAvatar"
          onPress={() =>
            // An athlete with their own login builds the avatar their teams see (their athlete
            // record); everyone else builds their own member avatar.
            persona === "athlete" && me.athleteId
              ? router.push({ pathname: "/avatar", params: { athleteId: me.athleteId } })
              : router.push("/avatar")
          }
        >
          <Button.Label>{t("avatar.picker.open")}</Button.Label>
        </Button>
      </View>

      {official && officialPill ? (
        <ListGroup className="rounded-md">
          <NavRow
            testID="me.officialPhoto"
            icon={BadgeCheck}
            title={t("mobile.staffPhoto.rowTitle")}
            accessibilityLabel={`${t("mobile.staffPhoto.rowTitle")}, ${t(officialPill.labelKey)}`}
            trailing={<Pill label={t(officialPill.labelKey)} tone={officialPill.tone} />}
            href="/official-photo"
          />
        </ListGroup>
      ) : null}

      {website ? (
        <ListGroup className="rounded-md">
          <ListGroup.Item
            testID="me.websiteProfile"
            accessibilityRole="button"
            accessibilityLabel={`${t("mobile.websiteProfile.title")}, ${t(websitePillKey(website.shows))}`}
            onPress={() =>
              router.push(persona === "coach" ? "/coach/website-profile" : "/staff/website-profile")
            }
          >
            <ListGroup.ItemPrefix>
              <Icon as={Globe} size={20} color="muted" />
            </ListGroup.ItemPrefix>
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("mobile.websiteProfile.title")}
              </ListGroup.ItemTitle>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix>
              <View className="flex-row items-center gap-2">
                <Pill
                  label={t(websitePillKey(website.shows))}
                  tone={website.shows ? "success" : website.shows === null ? "warning" : "neutral"}
                />
                <Icon as={ChevronRight} mirror size={18} color="muted" />
              </View>
            </ListGroup.ItemSuffix>
          </ListGroup.Item>
        </ListGroup>
      ) : null}
      {afterProfile}

      {/* Spec 045: sample-data notice and the academy setup (owners finish it in the console). */}
      <SampleDataBanner />
      <AcademySetupCard />
      <CampaignsCard />

      <View className="gap-2">
        <Eyebrow className="px-1">{t("common.academy")}</Eyebrow>
        {academy ? (
          <View
            accessible
            accessibilityLabel={t("mobile.me.academyA11y", { name: academy.name })}
            className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-4"
          >
            <Crest
              name={academy.name}
              color={academy.brandColor}
              logoUrl={academy.logoUrl}
              height={44}
            />
            <View className="flex-1">
              <Text className="font-heading-semibold text-base text-foreground">
                {academy.name}
              </Text>
              {membership ? (
                <Text className="font-body text-sm text-muted">
                  {membership.personas.map((p) => t(PERSONAS[p].labelKey)).join(" · ")}
                </Text>
              ) : null}
            </View>
          </View>
        ) : academyFailed ? (
          <Notice
            testID="me.academy.error"
            tone="danger"
            compact
            title={t("mobile.notifications.state.academyFailedTitle")}
            action={
              <LinkButton
                size="sm"
                testID="me.academy.retry"
                accessibilityLabel={t("mobile.queryState.retry")}
                onPress={() => void tenant.refetch()}
                className="h-auto min-h-11 px-0"
              >
                <LinkButton.Label className="font-body-semibold text-sm text-link">
                  {t("mobile.queryState.retry")}
                </LinkButton.Label>
              </LinkButton>
            }
          >
            {t(ERROR_COPY[errorKind(tenant.error, online)].descriptionKey)}
          </Notice>
        ) : (
          <Skeleton className="h-20 w-full rounded-md" />
        )}
      </View>

      {householdFirst ? null : household}

      {me.personas.length > 1 ? (
        <ListGroup className="rounded-md">
          <NavRow
            icon={ArrowLeftRight}
            title={t("mobile.shell.switchProfile")}
            description={t("mobile.me.viewingAs", { persona: t(PERSONAS[persona].labelKey) })}
            onPress={() => router.push("/switch-profile")}
          />
        </ListGroup>
      ) : null}

      <CareLinks />

      <ListGroup className="rounded-md">
        <NavRow
          testID="me.settings"
          icon={Settings}
          title={t("mobile.header.settings")}
          href="/settings"
        />
        <NavRow icon={Megaphone} title={t("mobile.header.announcements")} href="/announcements" />
        {showCamera ? (
          <NavRow
            testID="me.camera"
            icon={Video}
            title={t("mobile.camera.title")}
            description={t("mobile.camera.menuHint")}
            href="/camera"
          />
        ) : null}
        {communityOn ? (
          <NavRow
            testID="me.community"
            icon={UsersRound}
            title={t("mobile.community.title")}
            href="/community"
          />
        ) : null}
        {/* Help & support (spec 046, 6.1): help for this profile screen. */}
        <NavRow
          icon={LifeBuoy}
          title={t("support.help.title")}
          href={{ pathname: "/help", params: { from: pathname, entry: "profile" } }}
        />
      </ListGroup>

      {noAiForRole ? (
        <View className="items-center">
          <AiNotForRole />
        </View>
      ) : null}

      <ListGroup className="rounded-md">
        <ListGroup.Item
          testID="me.signOut"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.me.signOut")}
          onPress={confirmSignOut}
        >
          <ListGroup.ItemPrefix>
            <Icon as={LogOut} mirror size={20} color="danger" />
          </ListGroup.ItemPrefix>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold text-danger">
              {t("mobile.me.signOut")}
            </ListGroup.ItemTitle>
          </ListGroup.ItemContent>
        </ListGroup.Item>
      </ListGroup>
    </Screen>
  );
}

/** The Website profile row's word: shown, off, or the academy is waiting for an answer. */
function websitePillKey(shows: boolean | null) {
  return shows
    ? ("mobile.websiteProfile.shown" as const)
    : shows === null
      ? ("mobile.websiteProfile.notAnswered" as const)
      : ("mobile.websiteProfile.off" as const);
}
