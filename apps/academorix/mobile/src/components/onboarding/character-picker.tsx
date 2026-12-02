/*
 * The athlete character picker, as props-driven pieces (map B4: MobileArrivalCharacter and
 * AthleteCharactersPhone). No data hook lives here and no picture is bundled: the screen passes the
 * keys it was given and a `renderCharacter` that draws one (the brand asset map, once the build lane
 * lands it; see `src/functions/character.function.ts` for exactly what is missing). Rules (ATHLETE-CHARACTERS-DAY1):
 * before a pick the child's default cast character (`PersonAvatar`, from their public id; never
 * initials, CTO 27 Nov); a guardian with several children sees one grid per child;
 * nothing is picked for the family; a pick over a stored character asks again.
 *
 * - `CharacterPoster`: the hero poster with the child's character (or their default) on the end side.
 * - `ChildSwitcher`: one chip per child, the child being picked for is ringed and ticked.
 * - `CharacterGrid`: the default option first, then each character on the programme's kit tile;
 *   the chosen one has a ring and a check (colour is never the only signal).
 * - `CharacterNotice`: loading, saving, failed, offline, none and unavailable, in words.
 * - `AskAgainCard`: the confirmation before a pick replaces a stored character.
 */
import { Button, Skeleton } from "heroui-native";
import { Check } from "lucide-react-native";
import type { ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { Face } from "@/src/components/ui/staff-avatar";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { PersonAvatar } from "@/src/components/ui/person-avatar";
import { Empty } from "@/src/components/ui/empty";
import { useI18n } from "@/src/components/i18n/i18n";
import type { CharacterPickerStatus } from "@/src/functions/character.function";

/** One character the server's set offers: its key and the words that name it (never a person). */
export interface CharacterOption {
  key: string;
  label: string;
}

export interface CharacterPerson {
  id: string;
  firstName: string;
  lastName: string;
  /** A sport key or programme name for the tone. */
  programme?: string | null;
  /** The stored character key; null = none yet (the default shows, and the chip has no check). */
  character: string | null;
}

/**
 * Draws one character at `size` points for the child it is shown for (decorative: the label is on
 * the tile). The child's public id gives the default cast head where the picture is not in the app.
 */
export type RenderCharacter = (key: string, size: number, person: CharacterPerson) => ReactNode;

const fullName = (p: { firstName: string; lastName: string }) =>
  `${p.firstName} ${p.lastName}`.trim();

export function CharacterPoster({
  person,
  value,
  renderCharacter,
  index,
}: {
  person: CharacterPerson;
  /** The character shown now (stored or being tried); null = the default. */
  value: string | null;
  renderCharacter: RenderCharacter;
  index?: number;
}) {
  const { t } = useI18n();
  const name = fullName(person);
  return (
    <HeroPoster
      testID="character.poster"
      {...(index !== undefined ? { index } : {})}
      programme={person.programme}
      eyebrow={t("mobile.character.eyebrow")}
      title={t("mobile.character.posterTitle", { name: person.firstName })}
      cutout={
        value ? (
          renderCharacter(value, 140, person)
        ) : (
          <PersonAvatar kind="athlete" name={name} publicId={person.id} size={120} decorative />
        )
      }
    />
  );
}

export function ChildSwitcher({
  people,
  selectedId,
  onSelect,
  disabled = false,
}: {
  people: readonly CharacterPerson[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  if (people.length < 2) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel={t("mobile.character.switcherLabel")}
      contentContainerClassName="gap-2"
    >
      {people.map((p) => {
        const selected = p.id === selectedId;
        const name = fullName(p);
        return (
          <PressableScale
            key={p.id}
            testID={`character.child.${p.id}`}
            accessibilityRole="tab"
            accessibilityLabel={t(
              p.character !== null
                ? "mobile.character.childPicked"
                : "mobile.character.childNotPicked",
              { name },
            )}
            accessibilityState={{ selected }}
            disabled={disabled}
            onPress={() => onSelect(p.id)}
            className={`min-h-11 flex-row items-center gap-2 rounded-full border py-1 ps-1.5 pe-3 ${
              selected ? "border-accent bg-accent-soft" : "border-border bg-surface"
            }`}
          >
            <Face
              kind="athlete"
              size="xs"
              seed={p.id}
              avatar={p.character ? { character: p.character } : null}
              firstName={p.firstName}
              lastName={p.lastName}
              programme={p.programme ?? null}
            />
            <Text
              numberOfLines={1}
              className={`font-body-semibold text-sm ${selected ? "text-foreground" : "text-muted"}`}
            >
              {p.firstName}
            </Text>
            {p.character !== null ? (
              <Icon as={Check} size={14} color="success" strokeWidth={3} />
            ) : null}
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const TILE = 64;

function Tile({
  testID,
  label,
  selected,
  disabled,
  onPress,
  children,
  caption,
}: {
  testID: string;
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
  children: ReactNode;
  caption: string;
}) {
  const { t } = useI18n();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, checked: selected }}
      disabled={disabled}
      onPress={() => (selected ? undefined : onPress())}
      className="w-1/4 min-h-11 items-center gap-1 p-1.5"
    >
      <View
        className={`items-center justify-center rounded-2xl border-2 p-0.5 ${
          selected ? "border-accent" : "border-transparent"
        }`}
      >
        {children}
        {selected ? (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="absolute end-0 bottom-0 size-6 items-center justify-center rounded-full border-2 border-background bg-foreground"
          >
            <Icon as={Check} size={12} color="background" strokeWidth={3} />
          </View>
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        className={`font-body text-xs ${selected ? "font-body-semibold text-foreground" : "text-muted"}`}
      >
        {selected ? `${caption} · ${t("mobile.character.selected")}` : caption}
      </Text>
    </PressableScale>
  );
}

export function CharacterGrid({
  person,
  options,
  value,
  onPick,
  renderCharacter,
  disabled = false,
}: {
  person: CharacterPerson;
  options: readonly CharacterOption[];
  /** The key chosen now; null = the default. */
  value: string | null;
  onPick: (key: string | null) => void;
  renderCharacter: RenderCharacter;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const tone = programmeTone(person.programme);
  const name = fullName(person);
  return (
    <View
      testID="character.grid"
      accessibilityRole="radiogroup"
      accessibilityLabel={t("mobile.character.gridLabel", { name: person.firstName })}
      className="flex-row flex-wrap"
    >
      <Tile
        testID="character.option.initials"
        label={t("mobile.character.initialsA11y", { name })}
        caption={t("mobile.character.initials")}
        selected={value === null}
        disabled={disabled}
        onPress={() => onPick(null)}
      >
        <PersonAvatar kind="athlete" name={name} publicId={person.id} size={TILE} decorative />
      </Tile>
      {options.map((o) => (
        <Tile
          key={o.key}
          testID={`character.option.${o.key}`}
          label={t("mobile.character.optionA11y", { label: o.label })}
          caption={o.label}
          selected={value === o.key}
          disabled={disabled}
          onPress={() => onPick(o.key)}
        >
          <View
            className={`items-center justify-center overflow-hidden rounded-2xl ${tone.soft}`}
            style={{ width: TILE, height: TILE }}
          >
            {renderCharacter(o.key, TILE, person)}
          </View>
        </Tile>
      ))}
    </View>
  );
}

/** Loading, saving, failed, offline, none and unavailable, each in words (never a blank grid). */
export function CharacterNotice({
  status,
  onRetry,
}: {
  status: Exclude<CharacterPickerStatus, "ready">;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  if (status === "loading" || status === "saving")
    return (
      <View
        testID={`character.${status}`}
        accessible
        accessibilityLabel={status === "saving" ? t("mobile.character.saving") : undefined}
        accessibilityLiveRegion="polite"
        className="flex-row flex-wrap"
      >
        {Array.from({ length: 8 }, (_, i) => (
          <View key={i} className="w-1/4 items-center gap-1 p-1.5">
            <Skeleton className="rounded-2xl" style={{ width: TILE, height: TILE }} />
          </View>
        ))}
      </View>
    );
  const copy = {
    failed: ["mobile.character.failedTitle", "mobile.character.failedBody"],
    offline: ["mobile.character.offlineTitle", "mobile.character.offlineBody"],
    none: ["mobile.character.noneTitle", "mobile.character.noneBody"],
    unavailable: ["mobile.character.unavailableTitle", "mobile.character.unavailableBody"],
  } as const;
  const [title, body] = copy[status];
  return (
    <Empty
      compact
      pictogram="athlete"
      testID={`character.${status}`}
      title={t(title)}
      description={t(body)}
      {...(status === "failed" && onRetry
        ? {
            actionLabel: t("mobile.character.retry"),
            onAction: onRetry,
            actionTestID: "character.retry",
          }
        : {})}
    />
  );
}

/** Before a pick replaces a stored character the app asks again (frame 5). */
export function AskAgainCard({
  name,
  onChange,
  onKeep,
}: {
  name: string;
  onChange: () => void;
  onKeep: () => void;
}) {
  const { t } = useI18n();
  return (
    <View
      testID="character.ask"
      accessibilityRole="alert"
      className="gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <View className="gap-1">
        <Text accessibilityRole="header" className="font-heading-bold text-lg text-foreground">
          {t("mobile.character.askTitle", { name })}
        </Text>
        <Text className="font-body text-sm text-muted">
          {t("mobile.character.askBody", { name })}
        </Text>
      </View>
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          variant="secondary"
          testID="character.ask.keep"
          accessibilityLabel={t("mobile.character.askKeep")}
          onPress={onKeep}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.character.askKeep")}
          </Button.Label>
        </Button>
        <Button
          className="flex-1"
          testID="character.ask.change"
          accessibilityLabel={t("mobile.character.askChange")}
          onPress={onChange}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.character.askChange")}
          </Button.Label>
        </Button>
      </View>
    </View>
  );
}

/**
 * The picker body: the child switcher, then the grid or the state notice. The screen owns the
 * poster, the one accent action and what a pick does.
 */
export function CharacterPickerBody({
  status,
  people,
  personId,
  onSelectPerson,
  options,
  value,
  onPick,
  renderCharacter,
  onRetry,
}: {
  status: CharacterPickerStatus;
  people: readonly CharacterPerson[];
  personId: string | null;
  onSelectPerson: (id: string) => void;
  options: readonly CharacterOption[];
  value: string | null;
  onPick: (key: string | null) => void;
  renderCharacter: RenderCharacter;
  onRetry?: () => void;
}) {
  const person = people.find((p) => p.id === personId) ?? null;
  return (
    <View className="gap-4" testID="character.picker">
      <ChildSwitcher
        people={people}
        selectedId={personId}
        onSelect={onSelectPerson}
        disabled={status === "saving"}
      />
      {status !== "ready" ? (
        <CharacterNotice status={status} {...(onRetry ? { onRetry } : {})} />
      ) : person ? (
        <CharacterGrid
          person={person}
          options={options}
          value={value}
          onPick={onPick}
          renderCharacter={renderCharacter}
        />
      ) : null}
    </View>
  );
}
