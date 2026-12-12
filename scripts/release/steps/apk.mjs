import {existsSync} from "node:fs"
import {rename} from "node:fs/promises"
import {dirname, join} from "node:path"
import {apkMetadata, gradle, keystoreEnv} from "../lib/android.mjs"
import {apk, checkBundle, missingEnv, root} from "../lib/context.mjs"

export default {
  name: "apk",
  title: "Build the APK, signed with the distribution key",
  missing: () => [
    ...(existsSync(join(root, "android/app/google-services.json"))
      ? []
      : ["android/app/google-services.json"]),
    ...missingEnv("ANDROID_KEYSTORE_PATH", "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEYSTORE_ALIAS"),
  ],
  setup: [
    "Set ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD and ANDROID_KEYSTORE_ALIAS in",
    ".env.local (plus ANDROID_KEYSTORE_ALIAS_PASSWORD if the alias has its own password).",
    "This is the key gitea, zapstore and Obtainium updates are signed with, so it has to stay",
    "the same one forever.",
    "Download google-services.json for social.flotilla from the Firebase console (Project",
    "settings -> Your apps) into android/app/. Without it the app can't get an FCM token, and",
    "every install polls for notifications instead.",
  ],
  run: async () => {
    await checkBundle("android/app/src/main/assets/public")
    await gradle("assembleRelease", keystoreEnv("ANDROID"))

    const {outputFile} = await apkMetadata()

    await rename(join(dirname(apk), outputFile), apk)
  },
}
