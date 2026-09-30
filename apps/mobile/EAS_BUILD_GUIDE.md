# EAS Build Configuration Guide

## Overview
This guide covers building and deploying the Academorix mobile app using EAS (Expo Application Services).

## Prerequisites
- EAS CLI installed: `npm install -g eas-cli`
- EAS account with project setup
- Apple Developer account (for iOS)
- Google Play Developer account (for Android)

## Build Profiles

### Development Build
For testing on simulators and development devices.

```bash
# iOS Simulator
eas build --profile development --platform ios

# iOS Device (requires Apple ID)
eas build --profile development-device --platform ios --device

# Android Emulator
eas build --profile development --platform android

# Android Device
eas build --profile development --platform android --device
```

**Features**:
- Includes dev tools
- Fixture mode enabled
- Debug symbols included
- No code signing required (simulator)

### Preview Build
Internal testing via TestFlight (iOS) and internal track (Android).

```bash
eas build --profile preview --platform all
eas submit --profile production --platform ios
eas submit --profile production --platform android
```

**Features**:
- Staging environment
- Internal distribution only
- No App Store review
- Updateable via EAS Update

### Production Build
App Store and Google Play releases.

```bash
eas build --profile production --platform all
eas submit --profile production --platform ios
eas submit --profile production --platform android
```

**Features**:
- Production environment
- Strict mode (no fixtures)
- Optimized bundle
- Store-ready binaries

## Environment Variables

### Development
```bash
EXPO_PUBLIC_APP_ENV=development
EXPO_PUBLIC_API_MODE=fixture
```

### Preview
```bash
EXPO_PUBLIC_APP_ENV=staging
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_URL=https://staging.academorix.com
```

### Production
```bash
EXPO_PUBLIC_APP_ENV=production
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_URL=https://api.academorix.com
EXPO_PUBLIC_POSTHOG_KEY=<production-key>
```

## Secrets Management

Never commit secrets to the repository. Use EAS secrets:

```bash
# Set production secrets
eas secret:create --scope production --name POSTHOG_KEY --value <key>
eas secret:create --scope production --name STRIPE_KEY --value <key>

# Set preview secrets  
eas secret:create --scope preview --name POSTHOG_KEY --value <staging-key>
```

## Update Channels

### Development
```bash
eas update --branch development --message "Latest dev build"
```

### Preview
```bash
eas update --branch preview --message "QA build 1.0.0-beta.1"
```

### Production
```bash
eas update --branch production --message "Release 1.0.0"
```

## Build Triggers

### Manual Build
```bash
eas build --platform ios
```

### Git Tag Build (CI/CD)
```bash
# Tag triggers EAS build automatically
git tag v1.0.0
git push --tags
```

## Testing Builds

### Local Testing
```bash
# Install on simulator
eas build:run --platform ios --latest

# Install on device
eas build:run --platform ios --device
```

### TestFlight (iOS)
1. Build completes
2. EAS automatically submits to TestFlight
3. Internal testers receive build
4. Test notification + update prompt

### Internal Track (Android)
1. Build completes
2. EAS submits to internal track
3. Testers can download via Play Store

## Store Submission Checklist

### iOS App Store
- [ ] Bundle ID: `app.academorix.mobile`
- [ ] App name: "Academorix"
- [ ] Category: Education, Sports
- [ ] Age rating: 4+ (no objectionable content)
- [ ] Screenshots: iPhone 17 Pro, iPad Pro
- [ ] Description: Academy management app
- [ ] Keywords: academy, sports, youth, coaching
- [ ] Support URL: https://academorix.com/support
- [ ] Privacy URL: https://academorix.com/privacy

### Google Play
- [ ] Package: `app.academorix.mobile`
- [ ] App name: "Academorix"
- [ ] Category: Education, Sports
- [ ] Age range: Everyone
- [ ] Screenshots: Phone, Tablet
- [ ] Description: Academy management app
- [ ] Privacy policy URL
- [ ] Content rating questionnaire

## Troubleshooting

### Build Fails
```bash
# Check build logs
eas build:list

# View specific build
eas build:view [BUILD_ID]

# Re-run with verbose
eas build --platform ios --verbose
```

### iOS Signing Issues
```bash
# Check credentials
eas credentials

# Regenerate credentials (use with caution)
eas credentials --platform ios --regenerate
```

### Android Build Issues
```bash
# Check Gradle cache
eas build --platform android --clear-cache

# Check Keystore
eas credentials --platform android
```

### Update Issues
```bash
# Check channel
eas channel:list

# View updates
eas update:list

# Rollback if needed
eas update:rollback --channel production
```

## Cost Management

EAS pricing (as of 2026):
- **Free tier**: 30 builds/month (public repos)
- **Pro plan**: $29/month + build minutes
- **Enterprise**: Custom pricing

Build minutes:
- iOS: ~15 minutes per build
- Android: ~10 minutes per build
- Estimate 100 builds/month for active development

## Best Practices

1. **Use channels wisely**: Development builds can update freely, production builds should be careful
2. **Test on physical devices**: Simulators don't catch all issues
3. **Version bump**: Increment version for significant changes
4. **Bundle size**: Keep under 20MB for fast installs
5. **Update strategy**: Use EAS Update for JS changes, new build for native changes

## CI/CD Integration

See `.github/workflows/mobile.yml` for automated builds on:
- Push to main → Preview build
- Tag creation → Production build
- Pull request → Development build (checks only)

## Next Steps

1. Set up EAS project: `eas init --id`
2. Configure secrets for each environment
3. Run first development build
4. Test on physical devices
5. Submit to stores for review
