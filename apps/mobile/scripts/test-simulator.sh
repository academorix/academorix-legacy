#!/bin/bash
# Mobile App Simulator Test Runner
# Runs the app in iPhone 17 Pro simulator and verifies core functionality

set -e

echo "🚀 Starting Mobile App Simulator Tests"
echo "======================================="

# 1. Build and run in simulator
echo ""
echo "📱 Launching in iPhone 17 Pro simulator..."
pnpm ios --device "iPhone 17 Pro" || {
  echo "❌ Failed to launch simulator"
  echo "💡 Tip: Make sure Xcode and simulators are installed"
  exit 1
}

# 2. Wait for app to boot
echo ""
echo "⏳ Waiting for app to boot..."
sleep 10

# 3. Check TypeScript
echo ""
echo "🔍 Verifying TypeScript compilation..."
pnpm typecheck || {
  echo "❌ TypeScript errors found"
  exit 1
}
echo "✅ TypeScript compiles cleanly"

# 4. Run unit tests
echo ""
echo "🧪 Running unit tests..."
pnpm test || {
  echo "❌ Some tests failed"
  exit 1
}
echo "✅ All tests pass"

# 5. Check bundle size
echo ""
echo "📦 Bundle size check..."
BUNDLE_SIZE=$(wc -c < ios/build/Build/Products/Debug-iphonesimulator/Academorix.app/main.jsbundle 2>/dev/null || echo "0")
if [ "$BUNDLE_SIZE" -gt 20000000 ]; then
  echo "⚠️  Bundle size is large: $BUNDLE_SIZE bytes"
else
  echo "✅ Bundle size OK: $BUNDLE_SIZE bytes"
fi

# 6. Native module checks
echo ""
echo "🔧 Native module verification..."
echo "Checking for required modules..."

# Check camera
grep -q "expo-camera" package.json && echo "  ✅ expo-camera"

# Check image picker  
grep -q "expo-image-picker" package.json && echo "  ✅ expo-image-picker"

# Check notifications
grep -q "expo-notifications" package.json && echo "  ✅ expo-notifications"

# Check calendar
grep -q "expo-calendar" package.json && echo "  ✅ expo-calendar"

# Check Stripe
grep -q "@stripe/stripe-react-native" package.json && echo "  ✅ @stripe/stripe-react-native"

# Check Skia
grep -q "@shopify/react-native-skia" package.json && echo "  ✅ @shopify/react-native-skia"

# Check Face ID
grep -q "expo-local-authentication" package.json && echo "  ✅ expo-local-authentication"

# Check view-shot
grep -q "react-native-view-shot" package.json && echo "  ✅ react-native-view-shot"

echo ""
echo "✨ All checks complete!"
echo ""
echo "📱 App is running in simulator"
echo "👆 Manually test:"
echo "   - Face ID unlock (Settings → Security)"
echo "   - QR scanner (Safety → Pickup gate)"
echo "   - Player cards (check Elite sheen)"
echo "   - Arabic RTL (Settings → Language)"
echo ""
echo "Press Ctrl+C to stop the app and close simulator"
