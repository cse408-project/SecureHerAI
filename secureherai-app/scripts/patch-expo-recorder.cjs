// SDK 58 runs stopRecording on an async queue and activity callbacks on main.
// Serialize them so MediaRecorder.resume cannot run between stop and reset.
const fs = require("node:fs");
const path = require("node:path");
const root = path.dirname(require.resolve("expo-audio/package.json"));
const file = path.join(root, "android/src/main/java/expo/modules/audio/AudioRecorder.kt");
if (require(path.join(root, "package.json")).version.startsWith("58.")) {
  const source = fs.readFileSync(file, "utf8");
  const methods = /^  fun (pauseForSystem|resumeAfterSystemPause|stopRecording)\(/gm;
  const patched = source.replace(methods, "  @Synchronized fun $1(");
  if ((patched.match(/@Synchronized fun (pauseForSystem|resumeAfterSystemPause|stopRecording)\(/g) || []).length !== 3) {
    throw new Error("Check the expo-audio Android recorder lifecycle patch against the installed SDK.");
  }
  if (patched !== source) fs.writeFileSync(file, patched);
}
