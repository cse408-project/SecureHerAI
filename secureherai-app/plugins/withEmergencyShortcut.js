const fs = require("node:fs/promises");
const path = require("node:path");
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

module.exports = function withEmergencyShortcut(config) {
  const packageName = config.android.package;
  const scheme = typeof config.scheme === "string" ? config.scheme : "secureheraiapp";
  config = withAndroidManifest(config, (mod) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
    activity["meta-data"] ??= [];
    if (!activity["meta-data"].some((item) => item.$["android:name"] === "android.app.shortcuts")) {
      activity["meta-data"].push({
        $: { "android:name": "android.app.shortcuts", "android:resource": "@xml/secureher_shortcuts" },
      });
    }
    return mod;
  });
  return withDangerousMod(config, ["android", async (mod) => {
    const res = path.join(mod.modRequest.platformProjectRoot, "app", "src", "main", "res");
    await fs.mkdir(path.join(res, "xml"), { recursive: true });
    await fs.mkdir(path.join(res, "values"), { recursive: true });
    await Promise.all([
      fs.writeFile(path.join(res, "xml", "secureher_shortcuts.xml"), `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
    <capability android:name="actions.intent.OPEN_APP_FEATURE">
        <intent>
            <url-template android:value="${scheme}://{featureParam}" />
            <parameter android:name="feature" android:key="featureParam" android:required="true" />
        </intent>
    </capability>
    <shortcut android:shortcutId="emergency"
        android:shortcutShortLabel="@string/secureher_sos_shortcut"
        android:shortcutLongLabel="@string/secureher_sos_shortcut_long"
        android:icon="@mipmap/ic_launcher">
        <intent android:action="android.intent.action.VIEW" android:targetPackage="${packageName}"
            android:targetClass="${packageName}.MainActivity" android:data="${scheme}://emergency" />
        <capability-binding android:key="actions.intent.OPEN_APP_FEATURE">
            <parameter-binding android:key="feature" android:value="@array/secureher_sos_names" />
        </capability-binding>
    </shortcut>
</shortcuts>
`),
      fs.writeFile(path.join(res, "values", "secureher_shortcuts.xml"), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="secureher_sos_shortcut">SOS</string>
    <string name="secureher_sos_shortcut_long">Open Emergency SOS</string>
    <string-array name="secureher_sos_names">
        <item>SOS</item>
        <item>Emergency SOS</item>
    </string-array>
</resources>
`),
    ]);
    return mod;
  }]);
};
