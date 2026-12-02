# Store screenshots

App Store Connect and Play Console screenshots captured by Maestro.

## One command (iOS simulators, staging)

Capture both languages and export every store set. Needs the dedicated simulators
`academorix-shots-phone` (iPhone 17 Pro Max) and `academorix-shots-ipad` (iPad Pro 13" M5), the staging
e2e build (EAS build 9ad80ddb-2731-4e51-a616-b8d6fceab8c5, `EXPO_PUBLIC_API_URL=https://staging.api.academorix.com`)
unpacked to `~/.cache/academorix/Academorix.app`, and `maestro` on the PATH. In your own shell:

```bash
export EMAIL_SARA=... EMAIL_LINA=... DEMO_PASSWORD=...   # never in a file
cd <repo root>
~/.local/bin/exclusive.sh "academorix screenshots" bash apps/academorix/mobile/scripts/store-screenshots-all.sh
```

Output (raw captures stay in `.raw/`, gitignored):

```
store/screenshots/appstore/{en,ar}/{iphone-6.9,ipad-13}/*.png      1320x2868, 2064x2752
store/screenshots/play/{en,ar}/phone/*.png                        1080x1920
store/screenshots/play/{en,ar}/tablet-7/*.png                     1200x1920
store/screenshots/play/{en,ar}/tablet-10/*.png                    1600x2560
```

Play sets are the same captures scaled to fit and padded with white (`PAD_COLOR`), never stretched.
`store-screenshots-all.sh --export-only` redoes just the resize from `.raw/`.
The pickup shot issues one pickup code in the staging demo academy (it expires on its own).

## Google Play on Android emulators (staging)

Six shots per language, store order: `01-home`, `02-schedule`, `03-payments` (Sara), `04-coach-today`,
`05-register` (Lina), `06-athlete-progress` (Zain). Flow `__tests__/maestro/store-screenshots-play.yaml`; it sets
each persona's language (a server setting) and puts it back to English before signing out.
Needs the AVDs `academorix-shots-phone` (Pixel 8), `academorix-shots-tab7` (Nexus 7 2013, 1200x1920)
and `academorix-shots-tab10` (Pixel Tablet, 1600x2560 portrait) and a staging Release APK built with
`EXPO_PUBLIC_APP_ENV=staging EXPO_PUBLIC_API_URL=https://staging.api.academorix.com`
(`npx expo prebuild --platform android` then `./gradlew assembleRelease` in `apps/academorix/mobile/android`;
override the path with `APK=`). In your own shell, from the repo root:

```bash
export EMAIL_SARA=sara@elite.academy EMAIL_LINA=lina@elite.academy EMAIL_ZAIN=zain@student.elite.academy
read -rs DEMO_PASSWORD; export DEMO_PASSWORD     # never in a file
bash apps/academorix/mobile/scripts/store-screenshots-play.sh   # ONLY=phone|tablet-7|tablet-10 for one device
```

Output `store/screenshots/play/{en,ar}/{phone,tablet-7,tablet-10}/0N-name.png` at 1080x1920,
1200x1920 and 1600x2560, scaled to fit and padded with `#F9FBF5` (`PAD_COLOR`); raw captures in
`.raw-play/` (gitignored); `--export-only` redoes the resize.

## Layout (per-size capture, `store-screenshots.sh`)

```
store/screenshots/
├── en-US/                      # English (US) locale
│   ├── iphone-6.9/             # iPhone 16/17 Pro Max
│   │   ├── 01-home.png
│   │   ├── 02-pickup-code.png
│   │   ├── 03-register.png
│   │   ├── 04-schedule.png
│   │   ├── 05-invoices.png
│   │   └── 06-documents.png
│   ├── iphone-6.5/             # Older Pro Max models
│   ├── ipad-13/                # iPad Pro 12.9"
│   ├── android-phone/
│   ├── android-tablet-7/
│   └── android-tablet-10/
└── ar-SA/                      # Arabic (Saudi) locale, RTL
    ├── iphone-6.9/
    └── ... (same structure)
```

## Required sizes (portrait)

| Size               | w × h (px)                    | Alternate      | Devices                        |
| ------------------ | ----------------------------- | -------------- | ------------------------------ |
| iphone-6.9         | 1320 × 2868                   | 1290 × 2796    | 16/17 Pro Max, 15 Pro Max      |
| iphone-6.5         | 1284 × 2778                   | 1242 × 2688    | 11 Pro Max, XS Max             |
| ipad-13            | 2064 × 2752                   | 2048 × 2732    | iPad Pro M4 / 12.9"           |
| android-phone      | 1080 × 1920                   | —              | Generic Android phone          |
| android-tablet-7   | 9:16 ratio, 1080–7680 long side| —              | 7" Android tablet              |
| android-tablet-10  | 9:16 ratio, 1080–7680 long side| —              | 10" Android tablet             |

**Russian (`ru`)**: no own set yet; App Store Connect and Play show the English (`en-US`) set for
the Russian listing. Capture a `ru` set once the Maestro flow matches Russian labels.

**Android tablets**: any resolution within 1080–7680 px on the long side and a 9:16 aspect ratio (within 0.01 tolerance).

## Command

From `apps/academorix/mobile`:

```bash
# Set the environment (password from your shell; never in a file)
export EMAIL_SARA="sara@example.com"
export EMAIL_LINA="lina@example.com"
export DEMO_PASSWORD="your-demo-password"

# iOS (dedicated simulator, NOT the shared dev one)
./scripts/store-screenshots.sh --platform ios \\
  --device <udid> --size iphone-6.9 --locale en

./scripts/store-screenshots.sh --platform ios \\
  --device <udid> --size iphone-6.9 --locale ar

# Android (emulator)
./scripts/store-screenshots.sh --platform android \\
  --device <emulator-id> --size android-phone --locale en
```

The script:
1. Validates environment variables and refuses the shared dev simulator (UDID `BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1`).
2. Creates the output directory.
3. Runs the Maestro flow (signs in each persona, takes screenshots, signs out).
4. Verifies PNG pixel sizes with `sips` and exits 1 on mismatch.

**Never run on the shared dev simulator or Metro.** Use dedicated simulators/emulators with a Release build only.

## Screenshots (6 per locale, production modules only)

The file number is the store order (row 19.6); upload in that order.

1. **Family Home** (Sara): next session card.
2. **Safe pickup code** (Sara): Safety → pickup people & codes → "Code for me". Issues one real
   code in the demo academy; it expires on its own.
3. **Coach Register** (Lina): attendance for a session.
4. **Family Schedule** (Sara).
5. **Invoices** (Sara): the Payments tab list only, never a checkout or Pay screen.
6. **Documents / sign** (Sara): forms waiting for a signature.

No Studio, Footbar, AI, messaging, medical profile or unreleased features. Fictional demo world
only (staging seed or the review academy): no real child's name or face.

iPhone 6.9" and iPad 13" are both required (`supportsTablet: true`); 6.5" only if no 6.9" set
is uploaded. Plain device captures, no caption frames: there is no compositor in the repo.

## Who uploads

The **owner** uploads the sets to App Store Connect and Play Console after checking:
- Arabic screenshots are RTL with no clipped titles.
- Each device class has the correct size.
- The filenames match the order in the store listing.
{}