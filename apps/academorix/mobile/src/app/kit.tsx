/*
 * Kit gallery (mobile revamp A15): every kit piece on one scrolling page, fed FIXTURE props written
 * inline, to check each one beside the `MobileKit` board in a development build. Development only:
 *
 * - In a release build (`!__DEV__`) it renders nothing and redirects to "/", so a deep link to
 *   `academorix:///kit` lands on the normal entry route.
 * - It is in no navigation list: no tab, no `src/app/_layout.tsx` entry, no link anywhere, and the route
 *   inventory (`scripts/check-route-inventory.mjs`) skips it, so the Maestro tours never visit it.
 * - No images, no network and no hooks from `@academorix/api`; every name here is made up. (The staff
 *   face is asked for with `userId: null`, so no photo is requested.)
 * - Every word on this page is a dev-only English literal; `scripts/check-i18n-literals.mjs` skips
 *   this file (DEV_ONLY_FILES) for that reason.
 * - Light and dark: the gallery follows the device theme. Switch the device (or the simulator's
 *   appearance) to look at both; the same goes for the language and for right-to-left.
 *
 * Artwork that is not here yet: `ProductLockup` draws the Academorix wordmark alone until the
 * lockup art is supplied (`src/components/ui/lockups.ts`), so the four products look alike for now.
 */
import { Redirect, Stack } from "expo-router";
import { Button, ListGroup, useThemeColor } from "heroui-native";
import { CloudOff, FlaskConical, ShieldCheck, Target } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { BannerBar } from "@/src/components/ui/banner-bar";
import { Notice } from "@/src/components/ui/notice";
import { CodeDisplay, CodeField } from "@/src/components/ui/code-field";
import { CountUp } from "@/src/components/ui/count-up";
import { ExternalLink, ExternalMark } from "@/src/components/ui/external-mark";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { IllustrationPanel } from "@/src/components/ui/illustration-panel";
import { GlassTag, MediaStage, Sticker } from "@/src/components/ui/media-stage";
import { Icon } from "@/src/components/ui/icon";
import { LinkCard } from "@/src/components/ui/link-card";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { Pill } from "@/src/components/ui/pill";
import { NavRow } from "@/src/components/ui/nav-row";
import { PhotoCard } from "@/src/components/ui/photo-card";
import { ProductLockup, type LockupProduct } from "@/src/components/ui/product-lockup";
import { ProgressRing } from "@/src/components/ui/progress-ring";
import { Rise } from "@/src/components/ui/rise";
import { Screen } from "@/src/components/ui/screen";
import { SpeedBars } from "@/src/components/ui/speed-bars";
import { ChoiceChip } from "@/src/components/ui/choice-chip";
import { ChoiceGroup } from "@/src/components/ui/choice-group";
import { StatTile } from "@/src/components/ui/stat-tile";
import { StoryRing, type StoryRingState } from "@/src/components/ui/story-ring";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { FormField } from "@/src/components/ui/form-field";
import { FormScreen } from "@/src/components/ui/form-screen";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { AvatarGroup, Face, type AvatarGroupPerson } from "@/src/components/ui/staff-avatar";
import { Avatar } from "@/src/components/ui/avatar";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Body, Eyebrow, Heading } from "@/src/components/ui/typography";
import { PROGRAMMES, type Programme } from "@/src/functions/programme.function";

const PROGRAMME_LIST = Object.keys(PROGRAMMES) as Programme[];
const STORY_STATES: StoryRingState[] = ["unseen", "seen", "live", "own"];
const LOCKUPS_SHOWN: LockupProduct[] = ["pay", "studio", "shop", "showcase"];

/** Made-up people: first name, last name, a stable fake seed. */
const PEOPLE: AvatarGroupPerson[] = [
  { id: "p1", firstName: "Noor", lastName: "Haddad", seed: "kit-p1", sportKey: "football" },
  { id: "p2", firstName: "Omar", lastName: "Saleh", seed: "kit-p2", sportKey: "swimming" },
  { id: "p3", firstName: "Lina", lastName: "Park", seed: "kit-p3", sportKey: "tennis" },
  { id: "p4", firstName: "Zain", lastName: "Rahman", seed: "kit-p4", sportKey: "karate" },
  { id: "p5", firstName: "Maya", lastName: "Khoury", seed: "kit-p5", sportKey: "basketball" },
];

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <Eyebrow accessibilityRole="header">{title}</Eyebrow>
      {children}
    </View>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <View className="flex-row flex-wrap items-center gap-4">{children}</View>;
}

function Caption({ children }: { children: ReactNode }) {
  return <Text className="font-body text-xs text-muted">{children}</Text>;
}

export default function KitGallery() {
  // Release builds: nothing drawn, straight to the entry route.
  if (!__DEV__) return <Redirect href="/" />;
  return <KitGalleryBody />;
}

function KitGalleryBody() {
  // Animations play once on mount; bumping the key replays every one of them.
  const [run, setRun] = useState(0);
  const [typed, setTyped] = useState("12");
  const [switchOn, setSwitchOn] = useState(true);
  const [chipOn, setChipOn] = useState(true);
  const [fieldName, setFieldName] = useState("");
  const [fieldNote, setFieldNote] = useState("");
  const [chipOne, setChipOne] = useState<string | null>("cash");
  const [chipMany, setChipMany] = useState<readonly string[]>(["mon"]);
  const accent = useThemeColor("accent");
  const aquatic = useCSSVariable(programmeTone("swimming").colorVar);
  const ringColour = typeof aquatic === "string" ? aquatic : accent;

  return (
    <>
      <Stack.Screen options={{ title: "Kit" }} />
      <Screen contentClassName="gap-8">
        <Body className="text-sm text-muted">
          Development build only. Every piece with fixture props; compare with the MobileKit board.
        </Body>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Replay every animation"
          testID="kit.replay"
          onPress={() => setRun((n) => n + 1)}
          className="min-h-11 self-start justify-center rounded-lg border border-border bg-surface px-4"
        >
          <Text className="font-body-semibold text-sm text-foreground">Replay animations</Text>
        </Pressable>

        <Group title="MediaStage, GlassTag, Sticker">
          <MediaStage
            testID="kit.stage"
            ratio="16:9"
            label="Fixture picture, a pitch at dusk"
            programme="team"
            scrim
            rounded
            topStart={<GlassTag label="Live" />}
            topEnd={<GlassTag label="12 photos" />}
            bottomStart={<Sticker label="Player of the week" />}
            bottomEnd={<Sticker label="3-1" tone="dark" size="sm" />}
          />
          <Row>
            {(["1:1", "4:5", "9:16"] as const).map((ratio) => (
              <View key={ratio} className="w-24 gap-1">
                <MediaStage
                  ratio={ratio}
                  label={`Fixture stage ${ratio}`}
                  programme={PROGRAMME_LIST[ratio.length] ?? "elite"}
                  rounded
                />
                <Caption>{ratio}</Caption>
              </View>
            ))}
          </Row>
        </Group>

        <Group title="PhotoCard">
          <Row>
            <PhotoCard
              testID="kit.photoCard.a"
              className="w-[240px]"
              title="Under 10s beat the league leaders"
              subtitle="Match report, Saturday"
              pictureLabel="Fixture picture, a goal celebration"
              programme="team"
              scrim
              topStart={<GlassTag label="Match" />}
              onPress={() => undefined}
            />
            <PhotoCard
              testID="kit.photoCard.b"
              className="w-[240px]"
              title="Short title"
              pictureLabel="Fixture picture, a pool"
              programme="aquatic"
            />
          </Row>
        </Group>

        <Group title="StripeRow">
          <View className="gap-2">
            <StripeRow
              testID="kit.stripe.team"
              programme="team"
              title="Under 10s training"
              subtitle="Tue 17:00, Pitch 2"
              leading={<Face kind="athlete" size="base" firstName="Noor" lastName="Haddad" />}
              trailing={<ExternalMark />}
              onPress={() => undefined}
            />
            <StripeRow
              testID="kit.stripe.aquatic"
              programme="aquatic"
              title="Squad swim, a longer title that wraps over two lines at large text sizes"
              subtitle="Wed 18:30"
            />
            <StripeRow
              testID="kit.stripe.academy"
              title="Academy open day"
              subtitle="Academy-wide"
            />
          </View>
        </Group>

        <Group title="SwitchRow, list and plain">
          <ListGroup className="rounded-md">
            <SwitchRow
              testID="kit.switchRow.list"
              switchTestID="kit.switchRow.list.switch"
              title="Match reminders"
              description="A nudge an hour before kick-off"
              selected={switchOn}
              onSelectedChange={setSwitchOn}
              accessibilityLabel="Match reminders"
            />
            <SwitchRow
              title="Safety alerts"
              description="Always on for this academy"
              locked
              selected
              onSelectedChange={() => undefined}
              accessibilityLabel="Safety alerts"
            />
          </ListGroup>
          <SwitchRow
            variant="plain"
            className="rounded-md border border-border bg-surface p-3"
            titleClassName="font-body-semibold text-sm text-foreground"
            title="Share the usage summary"
            description="Plain row, for cards and forms"
            switchTestID="kit.switchRow.plain.switch"
            selected={switchOn}
            onSelectedChange={setSwitchOn}
            accessibilityLabel="Share the usage summary"
          />
        </Group>

        <Group title="LinkCard and NavRow, with an external link">
          <LinkCard
            testID="kit.linkCard.stripe"
            tile
            leading={<Icon as={Target} size={22} />}
            title="Team goals"
            description="2 proposals waiting, 1 behind"
            trailing={<Pill label="2 to review" tone="warning" />}
            onPress={() => undefined}
          />
          <LinkCard
            variant="card"
            testID="kit.linkCard.card"
            icon={ShieldCheck}
            title="Passkeys"
            description="Sign in with your face or fingerprint"
            onPress={() => undefined}
          />
          <ListGroup className="rounded-md">
            <NavRow
              testID="kit.navRow.internal"
              icon={Target}
              title="Notification settings"
              description="Choose what reaches this phone"
              onPress={() => undefined}
            />
            <NavRow
              testID="kit.navRow.external"
              icon={Target}
              title="Help centre"
              description="Opens in your browser"
              external
              onPress={() => undefined}
            />
          </ListGroup>
        </Group>

        <Group title="StoryRing, four states">
          <Row>
            {STORY_STATES.map((state, i) => (
              <StoryRing
                key={`${state}-${run}`}
                testID={`kit.story.${state}`}
                state={state}
                stateLabel={`Fixture ring, ${state}`}
                programme={PROGRAMME_LIST[i]}
                caption={state}
                liveTag="Live"
                onPress={() => undefined}
              >
                <Face
                  kind="athlete"
                  size="lg"
                  firstName={PEOPLE[i]?.firstName ?? "Noor"}
                  lastName={PEOPLE[i]?.lastName ?? "Haddad"}
                />
              </StoryRing>
            ))}
          </Row>
        </Group>

        <Group title="ProgressRing 40 / 64 / 96">
          <Row key={`ring-${run}`}>
            <ProgressRing size={40} value={35} color={ringColour} label="Fixture attendance" />
            <ProgressRing size={64} value={72} color={ringColour} label="Fixture attendance" />
            <ProgressRing size={96} value={100} color={accent} label="Fixture goal" />
          </Row>
        </Group>

        <Group title="SpeedBars">
          <View key={`bars-${run}`} className="gap-3">
            <SpeedBars value={20} label="Fixture goal, brand colour" />
            <SpeedBars value={64} color={ringColour} label="Fixture goal, programme tone" />
            <SpeedBars value={100} height={12} label="Fixture goal, tall" />
          </View>
        </Group>

        <Group title="CountUp">
          <Row>
            <CountUp key={`cu-a-${run}`} value={128} className="text-5xl" />
            <CountUp key={`cu-b-${run}`} value={9} className="text-3xl" />
          </Row>
        </Group>

        <Group title="ChoiceChip and ChoiceGroup">
          <Row>
            <ChoiceChip
              testID="kit.choiceChip.single"
              label="Fixture chip"
              count={3}
              selected={chipOn}
              onPress={() => setChipOn((v) => !v)}
            />
            <ChoiceChip
              testID="kit.choiceChip.off"
              label="Off"
              selected={false}
              onPress={() => {}}
            />
            <ChoiceChip
              testID="kit.choiceChip.disabled"
              label="Full"
              selected={false}
              disabled
              disabledReason="Fixture reason: this one is full"
              onPress={() => {}}
            />
          </Row>
          <ChoiceGroup
            label="Fixture pay with"
            showLabel
            testIDPrefix="kit.choiceGroup.one"
            options={[
              { value: "cash", label: "Cash" },
              { value: "card", label: "Card" },
              { value: "bank", label: "Bank transfer" },
            ]}
            value={chipOne}
            onChange={setChipOne}
          />
          <ChoiceGroup
            label="Fixture days"
            showLabel
            multiple
            testIDPrefix="kit.choiceGroup.many"
            options={[
              { value: "mon", label: "Mon" },
              { value: "wed", label: "Wed" },
              { value: "fri", label: "Fri", count: 2 },
            ]}
            value={chipMany}
            onChange={setChipMany}
          />
        </Group>

        <Group title="StatTile: count, decimal, loading">
          <View key={`stat-${run}`} className="flex-row gap-3">
            <StatTile
              value={12}
              count
              label="Fixture sessions"
              className="min-h-11 gap-2 rounded-lg p-3"
              testID="kit.stat.count"
            />
            <StatTile
              value="7.5"
              label="Fixture hours"
              className="min-h-11 gap-2 rounded-lg p-3"
              testID="kit.stat.text"
            />
            <StatTile
              value={null}
              count
              label="Fixture loading"
              className="min-h-11 gap-2 rounded-lg p-3"
              testID="kit.stat.loading"
            />
          </View>
        </Group>

        <Group title="Rise">
          <View key={`rise-${run}`} className="gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Rise key={i} index={i} className="rounded-lg border border-border bg-surface p-3">
                <Body className="text-sm">{`Block ${i + 1} arrives in order`}</Body>
              </Rise>
            ))}
          </View>
        </Group>

        <Group title="SuccessTick 24 / 48 / 72">
          <Row>
            <SuccessTick key={`t24-${run}`} size={24} label="Fixture done, small" />
            <SuccessTick key={`t48-${run}`} size={48} label="Fixture done" />
            <SuccessTick key={`t72-${run}`} size={72} label="Fixture done, large" />
          </Row>
        </Group>

        <Group title="CodeField and CodeDisplay">
          <Caption>Typed (idle): type digits; four digits is a full code.</Caption>
          <CodeField
            testID="kit.code.typed"
            length={4}
            value={typed}
            onChange={(code) => setTyped(code)}
            label="Fixture code, typed"
          />
          <Caption>Success (wave, then a tick)</Caption>
          <CodeField
            key={`code-ok-${run}`}
            testID="kit.code.success"
            length={4}
            value="4827"
            status="success"
            onChange={() => undefined}
            label="Fixture code, success"
          />
          <Caption>Error (shake, icon and words)</Caption>
          <CodeField
            key={`code-bad-${run}`}
            testID="kit.code.error"
            length={4}
            value="1111"
            status="error"
            onChange={() => undefined}
            label="Fixture code, error"
          />
          <Caption>CodeDisplay (a code that is shown)</Caption>
          <CodeDisplay
            key={`disp-${run}`}
            testID="kit.code.display"
            code="K7M2Q9"
            label="Fixture pickup code"
          />
          <CodeDisplay
            testID="kit.code.display.calm"
            code="480213"
            label="Fixture pickup code, calm"
            calm
          />
        </Group>

        <Group title="ExternalLink and ExternalMark">
          <ExternalLink
            testID="kit.external"
            label="Read the fixture policy"
            url="https://example.com"
          />
          <Row>
            <ExternalMark size={14} />
            <ExternalMark size={20} />
          </Row>
        </Group>

        <Group title="HeroPoster">
          <HeroPoster
            testID="kit.hero.team"
            programme="football"
            eyebrow="Football"
            title="Under 10s, Saturday match day"
            action={{ label: "Open the plan", onPress: () => undefined, testID: "kit.hero.action" }}
          />
          <HeroPoster testID="kit.hero.academy" eyebrow="Academy" title="Welcome back" />
        </Group>

        <Group title="ToneGlow">
          <View className="h-40 overflow-hidden rounded-lg border border-border bg-background">
            <ToneGlow testID="kit.glow" programme="swimming" height={160} />
            <View className="p-4">
              <Heading className="text-base">Pool tone behind the top of a body</Heading>
            </View>
          </View>
          <View className="h-40 overflow-hidden rounded-lg border border-border bg-background">
            <ToneGlow testID="kit.glow.academy" height={160} />
            <View className="p-4">
              <Heading className="text-base">Academy-wide, the accent</Heading>
            </View>
          </View>
        </Group>

        <Group title="Faces 24 / 32 / 40 / 64 (Face, Avatar)">
          {(["staff", "athlete", "guardian", "household"] as const).map((kind) => (
            <View key={kind} className="gap-1">
              <Caption>{kind}</Caption>
              <Row>
                {(["xs", "sm", "base", "lg"] as const).map((size) => (
                  <Face
                    key={size}
                    kind={kind}
                    size={size}
                    userId={null}
                    firstName="Lina"
                    lastName="Park"
                    sportKey="football"
                  />
                ))}
              </Row>
            </View>
          ))}
          <Caption>
            Avatar with a programme ring, and the 96 size (a person never gets initials)
          </Caption>
          <Row>
            <Avatar
              role="athlete"
              size="base"
              firstName="Omar"
              lastName="Saleh"
              programme="swimming"
            />
            <Avatar
              role="athlete"
              size="base"
              firstName="Omar"
              lastName="Saleh"
              seed="ath_kit_omar"
              programme="combat"
            />
            <Avatar role="athlete" size="xl" firstName="Maya" lastName="Khoury" />
          </Row>
        </Group>

        <Group title="AvatarGroup">
          <Row>
            <AvatarGroup testID="kit.group.xs" size="xs" people={PEOPLE} max={3} />
            <AvatarGroup testID="kit.group.sm" size="sm" people={PEOPLE} max={3} />
            <AvatarGroup testID="kit.group.base" size="base" people={PEOPLE.slice(0, 3)} max={3} />
            <AvatarGroup testID="kit.group.lg" size="lg" people={PEOPLE} max={2} />
          </Row>
        </Group>

        <Group title="IllustrationPanel">
          <IllustrationPanel
            testID="kit.panel"
            compact
            illustration="empty-week"
            title="Nothing on this week"
            description="Fixture sentence under the heading."
            actionLabel="Add a session"
            onAction={() => undefined}
            actionTestID="kit.panel.action"
          />
          <IllustrationPanel
            testID="kit.panel.calm"
            compact
            calm
            illustration="team-pennant"
            title="Calm variant"
            description="No motion, a smaller drawing, a quiet action."
          />
        </Group>

        <Group title="ProductLockup (wordmark fallback: the artwork is missing)">
          {LOCKUPS_SHOWN.map((product) => (
            <ProductLockup
              key={product}
              product={product}
              align="start"
              testID={`kit.lockup.${product}`}
            />
          ))}
          <ProductLockup product="pay" size="lg" testID="kit.lockup.pay.lg" />
        </Group>

        <Group title="Notice">
          <Notice tone="info" title="Info notice" testID="kit.notice.info">
            A title, a line of words and the tone's own icon.
          </Notice>
          <Notice
            tone="warning"
            title="Offline"
            role="alert"
            liveRegion="polite"
            testID="kit.notice.warning"
          >
            Changes wait on this phone and are sent when you are back online.
          </Notice>
          <Notice tone="danger" title="Danger notice" testID="kit.notice.danger">
            A danger notice is an alert by default.
          </Notice>
          <Notice tone="success" title="Success notice" testID="kit.notice.success">
            Success is the teal role, with its own icon.
          </Notice>
          <Notice
            tone="warning"
            icon={ShieldCheck}
            compact
            bordered={false}
            role="none"
            testID="kit.notice.compact"
          >
            Compact, no title, no hairline: a note inside a card.
          </Notice>
        </Group>

        <Group title="BannerBar">
          <BannerBar
            tone="warning"
            icon={FlaskConical}
            safeTop={false}
            testID="kit.banner.sandbox"
            actionLabel="Set up now"
            onAction={() => undefined}
            dismissLabel="Later"
            onDismiss={() => undefined}
          >
            A slim bar: an icon, one line, a text action and a close control.
          </BannerBar>
          <BannerBar tone="warning" icon={CloudOff} safeTop={false} testID="kit.banner.offline">
            Offline. Changes are waiting to be sent.
          </BannerBar>
        </Group>

        <Group title="MessageScreen">
          <View className="h-96 overflow-hidden rounded-lg border border-border">
            <MessageScreen
              shell="plain"
              rootTestID="kit.message.root"
              testID="kit.message"
              illustration="primer-kiosk"
              title="Not open yet"
              description="A whole-screen message: a drawing, a title, one sentence and at most one action."
              action={{ label: "Back", testID: "kit.message.action", onPress: () => undefined }}
              secondaryAction={{
                label: "Contact the academy",
                testID: "kit.message.secondary",
                onPress: () => undefined,
              }}
            />
          </View>
          <View className="h-48 overflow-hidden rounded-lg border border-border">
            <MessageScreen
              shell="note"
              rootTestID="kit.message.note"
              illustration="error"
              title="This link cannot be opened."
              action={{
                label: "Close",
                testID: "kit.message.note.close",
                onPress: () => undefined,
              }}
            />
          </View>
        </Group>
        <Group title="FormField">
          <FormField
            label="Full name"
            required
            error={fieldName.trim() === "" ? "Enter a name." : undefined}
            description="As it appears on the document."
            testID="kit.formField.name"
            value={fieldName}
            onChangeText={setFieldName}
            placeholder="Sara Al Nuaimi"
          />
          <FormField
            label="Email"
            kind="email"
            testID="kit.formField.email"
            value=""
            onChangeText={() => undefined}
            placeholder="you@example.com"
          />
          <FormField
            label="Note"
            multiline
            rows={3}
            testID="kit.formField.note"
            value={fieldNote}
            onChangeText={setFieldNote}
            placeholder="A text area, 128 high"
            inputProps={{ maxLength: 200 }}
          />
          <FormField
            label="Search"
            hideLabel
            testID="kit.formField.search"
            value=""
            onChangeText={() => undefined}
            placeholder="No visible label, read out as Search"
          />
        </Group>
        <Group title="FormScreen">
          <View className="h-96 overflow-hidden rounded-lg border border-border bg-background">
            <FormScreen
              testID="kit.formScreen.root"
              glow={{ height: 160, testID: "kit.formScreen.glow" }}
              contentClassName="gap-5 px-5 pb-6 pt-6"
              footer={
                <View className="gap-3 border-t border-border bg-background px-5 pb-6 pt-3">
                  <Button
                    testID="kit.formScreen.submit"
                    size="lg"
                    accessibilityLabel="Save"
                    onPress={() => undefined}
                  >
                    <Button.Label className="font-body-semibold">Save</Button.Label>
                  </Button>
                </View>
              }
            >
              <View className="gap-1">
                <Heading>New note</Heading>
                <Body>The frame keeps the keyboard clear and the Save bar in view.</Body>
              </View>
              <FormField
                label="Title"
                testID="kit.formScreen.title"
                value={fieldName}
                onChangeText={setFieldName}
                placeholder="A short title"
              />
              <FormField
                label="Details"
                multiline
                rows={3}
                testID="kit.formScreen.details"
                value={fieldNote}
                onChangeText={setFieldNote}
                placeholder="A text area"
              />
            </FormScreen>
          </View>
        </Group>
      </Screen>
    </>
  );
}
