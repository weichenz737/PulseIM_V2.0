#!/bin/bash
set -euo pipefail

target="${1:-booted}"
if [[ "$target" == booted ]]; then
  target="$(xcrun simctl list devices booted -j | node -e '
    const devices = Object.values(JSON.parse(require("node:fs").readFileSync(0, "utf8")).devices).flat()
      .filter(device => device.state === "Booted");
    if (devices.length !== 1) {
      console.error("Boot one simulator or pass a simulator UDID to npm run cap:run:ios -- <UDID>.");
      process.exit(1);
    }
    process.stdout.write(devices[0].udid);
  ')"
fi

xcrun simctl bootstatus "$target" -b
build_dir="ios/DerivedData/$target"
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -destination "platform=iOS Simulator,id=$target" -derivedDataPath "$build_dir" \
  CODE_SIGNING_ALLOWED=NO build
app="$build_dir/Build/Products/Debug-iphonesimulator/App.app"
bundle_id="$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")"
xcrun simctl install "$target" "$app"
xcrun simctl terminate "$target" "$bundle_id" >/dev/null 2>&1 || true
xcrun simctl launch "$target" "$bundle_id"
