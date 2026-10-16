/**
 * Figentra file contract:
 * Purpose: registers every composition — each feature × language for the feature pieces, each language (and format)
 *          for the launch pieces. Ids are `<Comp>-<key>-<lang>[-<n>]`; scripts/render.mjs maps them to out/ paths.
 * Scope: apps/reels.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { Composition, Folder, Still } from "remotion";
import { FORMATS } from "./brand/formats";
import { loadBrandFonts } from "./brand/fonts";
import { FPS } from "./brand/motion";
import { LANGS } from "./brand/theme";
import { FEATURES, featureKey, STORY_SETS, TEXT_POSTS } from "./content/load";
import { StoryFrame, TeaserReel, TextPost } from "./compositions/Stories";
import {
  FeatureCarousel,
  featureMetadata,
  FeaturePost,
  FeatureReel,
  FeatureStory,
  reelTiming,
} from "./compositions/Feature";
import {
  CountdownStory,
  LaunchFilm,
  launchMetadata,
  PricingStill,
  Teaser,
} from "./compositions/Launch";

loadBrandFonts();

/** Countdown stories are rendered for these days-to-launch. */
const COUNTDOWN_DAYS = [7, 3, 1];

const f916 = FORMATS["9x16"];
const f45 = FORMATS["4x5"];
const f11 = FORMATS["1x1"];

export function RemotionRoot() {
  return (
    <>
      <Folder name="FeatureReel">
        {FEATURES.flatMap((f) =>
          LANGS.map((lang) => (
            <Composition
              key={`${featureKey(f)}-${lang}`}
              id={`FeatureReel-${featureKey(f)}-${lang}`}
              component={FeatureReel}
              fps={FPS}
              width={f916.width}
              height={f916.height}
              durationInFrames={reelTiming(undefined).total}
              defaultProps={{ feature: featureKey(f), lang }}
              calculateMetadata={featureMetadata}
            />
          )),
        )}
      </Folder>
      <Folder name="FeatureStory">
        {FEATURES.flatMap((f) =>
          LANGS.map((lang) => (
            <Composition
              key={`${featureKey(f)}-${lang}`}
              id={`FeatureStory-${featureKey(f)}-${lang}`}
              component={FeatureStory}
              fps={FPS}
              width={f916.width}
              height={f916.height}
              durationInFrames={15 * FPS}
              defaultProps={{ feature: featureKey(f), lang }}
              calculateMetadata={async (o) => ({
                props: (await featureMetadata(o)).props ?? o.props,
              })}
            />
          )),
        )}
      </Folder>
      <Folder name="FeatureCarousel">
        {FEATURES.flatMap((f) =>
          LANGS.flatMap((lang) =>
            [1, 2, 3, 4, 5].map((slide) => (
              <Still
                key={`${featureKey(f)}-${lang}-${slide}`}
                id={`FeatureCarousel-${featureKey(f)}-${lang}-${slide}`}
                component={FeatureCarousel}
                width={f45.width}
                height={f45.height}
                defaultProps={{ feature: featureKey(f), lang, slide }}
                calculateMetadata={async (o) => ({
                  props: (await featureMetadata(o)).props ?? o.props,
                })}
              />
            )),
          ),
        )}
      </Folder>
      <Folder name="FeaturePost">
        {FEATURES.flatMap((f) =>
          LANGS.map((lang) => (
            <Still
              key={`${featureKey(f)}-${lang}`}
              id={`FeaturePost-${featureKey(f)}-${lang}`}
              component={FeaturePost}
              width={f11.width}
              height={f11.height}
              defaultProps={{ feature: featureKey(f), lang }}
              calculateMetadata={async (o) => ({
                props: (await featureMetadata(o)).props ?? o.props,
              })}
            />
          )),
        )}
      </Folder>
      <Folder name="LaunchFilm">
        {LANGS.flatMap((lang) =>
          (["16x9", "9x16"] as const).map((format) => (
            <Composition
              key={`${format}-${lang}`}
              id={`LaunchFilm-${format}-${lang}`}
              component={LaunchFilm}
              fps={FPS}
              width={FORMATS[format].width}
              height={FORMATS[format].height}
              durationInFrames={60 * FPS}
              defaultProps={{ lang, format }}
              calculateMetadata={launchMetadata}
            />
          )),
        )}
      </Folder>
      <Folder name="Teaser">
        {LANGS.map((lang) => (
          <Composition
            key={lang}
            id={`Teaser-${lang}`}
            component={Teaser}
            fps={FPS}
            width={f916.width}
            height={f916.height}
            durationInFrames={8 * FPS}
            defaultProps={{ lang }}
          />
        ))}
      </Folder>
      <Folder name="Countdown">
        {LANGS.flatMap((lang) =>
          COUNTDOWN_DAYS.map((days) => (
            <Composition
              key={`${days}-${lang}`}
              id={`Countdown-${days}-${lang}`}
              component={CountdownStory}
              fps={FPS}
              width={f916.width}
              height={f916.height}
              durationInFrames={6 * FPS}
              defaultProps={{ lang, days }}
            />
          )),
        )}
      </Folder>
      <Folder name="Story">
        {Object.entries(STORY_SETS).flatMap(([set, s]) =>
          LANGS.flatMap((lang) =>
            s[lang].map((_, i) => (
              <Composition
                key={`${set}-${i + 1}-${lang}`}
                id={`Story-${set}-${i + 1}-${lang}`}
                component={StoryFrame}
                fps={FPS}
                width={f916.width}
                height={f916.height}
                durationInFrames={5 * FPS}
                defaultProps={{ set, n: i + 1, lang }}
              />
            )),
          ),
        )}
      </Folder>
      <Folder name="TeaserReel">
        {LANGS.map((lang) => (
          <Composition
            key={lang}
            id={`TeaserReel-${lang}`}
            component={TeaserReel}
            fps={FPS}
            width={f916.width}
            height={f916.height}
            durationInFrames={10 * FPS}
            defaultProps={{ lang }}
          />
        ))}
      </Folder>
      <Folder name="TextPost">
        {Object.entries(TEXT_POSTS).flatMap(([post, p]) =>
          LANGS.filter((lang) => p[lang]).map((lang) => (
            <Still
              key={`${post}-${lang}`}
              id={`TextPost-${post}-${lang}`}
              component={TextPost}
              width={FORMATS[p.format].width}
              height={FORMATS[p.format].height}
              defaultProps={{ post, lang }}
            />
          )),
        )}
      </Folder>
      <Folder name="Pricing">
        {LANGS.map((lang) => (
          <Still
            key={lang}
            id={`Pricing-${lang}`}
            component={PricingStill}
            width={f45.width}
            height={f45.height}
            defaultProps={{ lang }}
          />
        ))}
      </Folder>
    </>
  );
}
