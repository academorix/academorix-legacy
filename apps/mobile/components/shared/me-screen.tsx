import { useQueryClient } from "@tanstack/react-query";
import { avatarRoleForAny } from "@academorix/domain";
import { useMyStaffPhoto, useTenantContext } from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";
import { router, usePathname } from "expo-router";
import { Button, ListGroup, Skeleton } from "heroui-native";
import {
  ArrowLeftRight,
  BadgeCheck,
  LifeBuoy,
  LogOut,
  Megaphone,
  Settings,
  UsersRound,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { Crest } from "@/components/brand/crest";
import { CareLinks } from "@/components/care/care-links";
import { AcademySetupCard, SampleDataBanner } from "@/components/onboarding/onboarding-cards";
import { CampaignsCard } from "@/components/marketing/campaigns-card";

import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { NavRow } from "@/components/ui/nav-row";
import { ERROR_COPY, errorKind } from "@/components/ui/error-kind";
import { Notice } from "@/components/ui/notice";
import { Pill } from "@/components/ui/pill";
import { PressableScale } from "@/components/ui/press";
import { Screen } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
import { useIsOnline } from "@/lib/connectivity";
import { useT } from "@/lib/i18n";
import { useLeaveGuard } from "@/lib/leave-guard";
import { useModuleOn } from "@/lib/modules";
import { PERSONAS } from "@/lib/persona";
import { useSignedIn } from "@/lib/session";
import { isStaffPersona, staffPhotoPill } from "@/lib/staff-photo";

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
  const membership = me.memberships.find((m) => m.tenant.id === me.activeTenantId);
  // Never a skeleton for ever: the active membership, else the first one, stands in while the
  // academy's own read is out; with neither and a read that is not coming, a Notice says so.
  const academy = tenant.data?.tenant ?? membership?.tenant ?? me.memberships[0]?.tenant ?? null;
  const academyFailed = !academy && (tenant.isError || tenant.fetchStatus === "idle");
  // Staff official photo (2026-11-14): only in a staff persona, and only when the server says
  // the member holds a staff role here (`eligible`). Families and athletes never see a slot.
  const staff = isStaffPersona(persona);
  const mine = useMyStaffPhoto(staff);
  const official = staff && mine.data?.eligible ? mine.data : null;
  const officialPill = official ? staffPhotoPill(official) : null;

  const doSignOut = () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void signOut().then(
      () => toast.show({ label: t("mobile.me.signedOut") }),
      () => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({ variant: "danger", label: t("mobile.me.signOutFailed") });
      },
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
              <PressableScale
                testID="me.academy.retry"
                accessibilityRole="button"
                accessibilityLabel={t("mobile.queryState.retry")}
                onPress={() => void tenant.refetch()}
                className="min-h-11 justify-center"
              >
                <Text className="font-body-semibold text-sm text-link">
                  {t("mobile.queryState.retry")}
                </Text>
              </PressableScale>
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
