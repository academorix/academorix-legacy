import { isApiError, type WebsiteProfileView } from "@academorix/api";
import {
  useMyStaffPhoto,
  useMyWebsiteProfile,
  useSaveMyWebsiteProfile,
} from "@academorix/api/react";
import { avatarRoleForAny } from "@academorix/domain";
import { router } from "expo-router";
import { Button, Label, ListGroup, Switch, TextArea, TextField } from "heroui-native";
import { Check, PencilLine } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { Avatar } from "@/src/components/ui/avatar";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { OfflineBanner } from "@/src/components/ui/offline-banner";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { formatDate } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useT } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";
import { useToast } from "@/src/functions/toast.function";

/** The bio's limit (the server's too). */
const BIO_LIMIT = 160;

const day = (iso: string) =>
  formatDate(new Date(iso), { day: "numeric", month: "short", year: "numeric" });

/**
 * Me › "Website profile" (board CoachConsent): a staff member's own answer to "Show me on the
 * academy website". Opened from Me and from the academy's ask (notification
 * `staff.website_profile_asked`). Never answered: the ask, with the card families would see, the
 * surname switch and the short bio, "Yes, show my profile" or "Not now". Answered: the switch
 * ("On since …"), the same card and the same choices. Only the member can say yes; turning it off
 * takes the profile off the website within minutes, and the academy is told.
 */
export function WebsiteProfileScreen() {
  const q = useMyWebsiteProfile();
  return (
    <QueryState query={q}>{(d) => <Body profile={d} refetch={() => q.refetch()} />}</QueryState>
  );
}

function Body({
  profile,
  refetch,
}: {
  profile: WebsiteProfileView;
  refetch: () => Promise<unknown>;
}) {
  const t = useT();
  const { toast } = useToast();
  const { me } = useSignedIn();
  const online = useIsOnline();
  const save = useSaveMyWebsiteProfile();
  const photo = useMyStaffPhoto().data;
  const academy = me.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name ?? "";

  const [showSurname, setShowSurname] = useState(profile.showSurname);
  const [bio, setBio] = useState(profile.bio);
  const [editingBio, setEditingBio] = useState(false);
  // The server's answer wins after every save or refresh.
  // Each field follows its own saved value, so saving the switch keeps a bio draft being typed:
  // the draft is replaced while rendering, only when that field's saved value changed.
  const [savedSurname, setSavedSurname] = useState(profile.showSurname);
  if (savedSurname !== profile.showSurname) {
    setSavedSurname(profile.showSurname);
    setShowSurname(profile.showSurname);
  }
  const [savedBio, setSavedBio] = useState(profile.bio);
  if (savedBio !== profile.bio) {
    setSavedBio(profile.bio);
    setBio(profile.bio);
  }

  const asking = profile.shows === null;
  const bioTooLong = bio.trim().length > BIO_LIMIT;
  const busy = save.isPending;

  const send = async (
    shows: boolean,
    extra: { showSurname?: boolean; bio?: string } = {},
    // The surname switch saves on its own: when that save fails the switch goes back to what is saved.
    revertSurnameOnError = false,
  ) => {
    try {
      await save.mutateAsync({ shows, showSurname, bio: bio.trim(), ...extra });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: shows ? t("mobile.websiteProfile.savedOn") : t("mobile.websiteProfile.savedOff"),
      });
      // The surname switch sends the saved bio (an `extra.bio`): it keeps the bio editor and its draft open.
      if (extra.bio === undefined) setEditingBio(false);
    } catch (e) {
      if (revertSurnameOnError) setShowSurname(profile.showSurname);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: t("mobile.labels.error.generic"),
        description: isApiError(e, "aborted")
          ? t("mobile.labels.error.aborted")
          : e instanceof Error
            ? e.message
            : undefined,
      });
      if (isApiError(e, "aborted")) void refetch();
    }
  };

  const name =
    showSurname && profile.surname ? `${profile.firstName} ${profile.surname}` : profile.firstName;
  const approved = photo?.eligible ? (photo.approved?.url ?? null) : null;

  const card = (
    <View
      accessible
      accessibilityLabel={t("mobile.websiteProfile.cardA11y", {
        name,
        role: profile.title,
      })}
      testID="websiteProfile.card"
      className="flex-row items-start gap-4 rounded-md border border-border bg-surface p-4"
    >
      <Avatar
        role={avatarRoleForAny(me.grants.map((g) => g.role))}
        firstName={profile.firstName}
        lastName={profile.surname}
        photoUrl={approved}
        verified={!!approved}
        photoCachePolicy={approved ? "memory" : undefined}
        shape="circle"
        size="lg"
        seed={me.user.id}
        avatar={me.user.avatar}
      />
      <View className="flex-1 gap-1">
        <Text className="font-heading-semibold text-lg text-foreground">{name}</Text>
        {profile.title ? (
          <Text className="font-body text-sm text-muted">{profile.title}</Text>
        ) : null}
        {bio.trim() ? (
          <Text className="font-body text-sm text-foreground">{bio.trim()}</Text>
        ) : null}
      </View>
    </View>
  );

  const choices = (
    <View className="gap-3">
      <ListGroup className="rounded-md">
        <ListGroup.Item accessible={false}>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("mobile.websiteProfile.showSurname")}
            </ListGroup.ItemTitle>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <Switch
              testID="websiteProfile.surname"
              isDisabled={busy}
              isSelected={showSurname}
              onSelectedChange={(on) => {
                void Haptics.selectionAsync();
                setShowSurname(on);
                // Answered already: the switch saves at once, like every settings switch. It sends the
                // saved bio, never an unsaved draft (a draft over the limit would make the server refuse
                // the switch); the draft goes only with "Save bio".
                if (!asking && profile.shows !== null)
                  void send(profile.shows, { showSurname: on, bio: profile.bio }, true);
              }}
              accessibilityLabel={t("mobile.websiteProfile.showSurname")}
            />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
      </ListGroup>
      {editingBio ? (
        <View className="gap-2">
          <TextField isInvalid={bioTooLong}>
            <Label>{t("mobile.websiteProfile.bioLabel")}</Label>
            <TextArea
              testID="websiteProfile.bio"
              value={bio}
              onChangeText={setBio}
              placeholder={t("mobile.websiteProfile.bioPlaceholder")}
              numberOfLines={3}
              accessibilityLabel={t("mobile.websiteProfile.bioLabel")}
              className="font-body"
            />
          </TextField>
          <Text
            className={`font-body text-xs ${bioTooLong ? "text-danger" : "text-muted"}`}
            accessibilityLiveRegion="polite"
          >
            {t("mobile.websiteProfile.bioCount", {
              count: bio.trim().length,
              limit: BIO_LIMIT,
            })}
          </Text>
          {!asking && profile.shows !== null ? (
            <Button
              variant="secondary"
              testID="websiteProfile.saveBio"
              accessibilityLabel={t("mobile.websiteProfile.saveBio")}
              isDisabled={busy || bioTooLong || !online}
              onPress={() => void send(profile.shows ?? false)}
            >
              {busy ? <ButtonSpinner /> : <Icon as={Check} size={16} />}
              <Button.Label className="font-body-semibold">
                {t("mobile.websiteProfile.saveBio")}
              </Button.Label>
            </Button>
          ) : null}
        </View>
      ) : (
        <Button
          variant="secondary"
          testID="websiteProfile.editBio"
          accessibilityLabel={t("mobile.websiteProfile.editBio")}
          isDisabled={busy}
          onPress={() => {
            void Haptics.selectionAsync();
            setEditingBio(true);
          }}
        >
          <Icon as={PencilLine} size={16} />
          <Button.Label className="font-body-semibold">
            {t("mobile.websiteProfile.editBio")}
          </Button.Label>
        </Button>
      )}
    </View>
  );

  if (asking)
    return (
      <Screen onRefresh={refetch} testID="websiteProfile.ask" contentClassName="pt-6">
        <View className="gap-2">
          <Eyebrow>{t("mobile.websiteProfile.academyAsks", { academy })}</Eyebrow>
          <Title>{t("mobile.websiteProfile.askTitle")}</Title>
        </View>
        <OfflineBanner />
        {card}
        {choices}
        <Text className="font-body text-sm text-muted">
          {profile.host
            ? t("mobile.websiteProfile.askNote", { host: profile.host })
            : t("mobile.websiteProfile.askNoteNoHost")}
        </Text>
        <View className="gap-2">
          <Button
            size="lg"
            testID="websiteProfile.yes"
            accessibilityLabel={t("mobile.websiteProfile.yes")}
            isDisabled={busy || bioTooLong || !online}
            onPress={() => void send(true)}
          >
            {busy ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.websiteProfile.yes")}
            </Button.Label>
          </Button>
          <Button
            variant="ghost"
            testID="websiteProfile.notNow"
            accessibilityLabel={t("mobile.websiteProfile.notNow")}
            isDisabled={busy}
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.websiteProfile.notNow")}
            </Button.Label>
          </Button>
        </View>
      </Screen>
    );

  const on = profile.shows === true;
  return (
    <Screen onRefresh={refetch} testID="websiteProfile.answered">
      <View className="gap-2">
        <View className="flex-row" accessibilityLiveRegion="polite">
          <Pill
            label={on ? t("mobile.websiteProfile.shown") : t("mobile.websiteProfile.off")}
            tone={on ? "success" : "neutral"}
          />
        </View>
      </View>
      <OfflineBanner />
      <ListGroup className="rounded-md">
        <ListGroup.Item accessible={false}>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("mobile.websiteProfile.switch")}
            </ListGroup.ItemTitle>
            {profile.since ? (
              <ListGroup.ItemDescription className="font-body">
                {on
                  ? t("mobile.websiteProfile.onSince", { date: day(profile.since) })
                  : t("mobile.websiteProfile.offSince", { date: day(profile.since) })}
              </ListGroup.ItemDescription>
            ) : null}
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <Switch
              testID="websiteProfile.switch"
              isDisabled={busy || !online}
              isSelected={on}
              onSelectedChange={(next) => void send(next)}
              accessibilityLabel={t("mobile.websiteProfile.switch")}
            />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
      </ListGroup>
      <Text className="font-body text-sm text-muted">{t("mobile.websiteProfile.offNote")}</Text>
      {card}
      <Text className="font-body text-sm text-muted">{t("mobile.websiteProfile.photoNote")}</Text>
      {choices}
      {profile.host ? (
        <Text className="font-body text-sm text-muted">
          {t("mobile.websiteProfile.whereNote", { host: profile.host })}
        </Text>
      ) : null}
    </Screen>
  );
}
