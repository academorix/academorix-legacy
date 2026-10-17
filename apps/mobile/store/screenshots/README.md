# Store screenshots

App Store Connect and Play Console screenshots captured by Maestro.

## Layout

```
store/screenshots/
├── en-US/                      # English (US) locale
│   ├── iphone-6.9/             # iPhone 16/17 Pro Max
│   │   ├── 01-home.png
│   │   ├── 02-schedule.png
│   │   ├── 03-payments.png
│   │   ├── 04-today.png
│   │   ├── 05-register.png
│   │   └── 06-progress.png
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

From `apps/mobile`:

```bash
# Set the environment (password from your shell; never in a file)
export EMAIL_SARA="sara@example.com"
export EMAIL_LINA="lina@example.com"
export EMAIL_ZAIN="zain@example.com"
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

1. **Family Home** — next session card, upcoming schedule.
2. **Family Schedule** — week view.
3. **Family Payments** — invoice list.
4. **Coach Today** — today's sessions.
5. **Coach Register** — attendance screen for a session.
6. **Athlete Progress** — player card.

No Studio, Footbar, AI, messaging, medical, or unreleased features.

## Who uploads

The **owner** uploads the sets to App Store Connect and Play Console after checking:
- Arabic screenshots are RTL with no clipped titles.
- Each device class has the correct size.
- The filenames match the order in the store listing.
{}