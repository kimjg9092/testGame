# Inner Gate — Android APK build

The mobile build runs the entire game in the WebView (no Python backend).
We use [Capacitor](https://capacitorjs.com/) to wrap `renderer/` as an APK.

## One-time setup

1. Install Android tooling
   - **JDK 17** (Temurin or Oracle)
   - **Android Studio** (installs the SDK + platform-tools + emulator)
   - Open Android Studio once and accept SDK license prompts.
   - Set environment variables:
     - `JAVA_HOME` → JDK install dir
     - `ANDROID_HOME` → e.g. `C:\Users\<you>\AppData\Local\Android\Sdk`
     - Add `%ANDROID_HOME%\platform-tools` to `PATH`

2. Install JS deps and add the Android platform:
   ```bash
   cd D:\02_PROJECT_GAME
   npm install
   npm run cap:add:android
   ```
   This creates an `android/` folder (a real Gradle project) — commit it.

## Build a debug APK

```bash
npm run android:debug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`

Copy that file to your phone and install (allow "install from unknown sources").

## Iterate

Whenever you change files under `renderer/`:
```bash
npm run cap:sync
```
Then rebuild with `npm run android:debug` (or open Android Studio with
`npm run cap:open:android` and use the Run button — works with a USB-tethered
phone in developer mode).

## Notes

- The `connect-src 'none'` CSP in `renderer/index.html` matches the offline
  mobile build. If you later add a multiplayer server, allowlist its origin.
- Portrait orientation is enforced by the viewport meta + canvas sizing;
  Android-side lock can be added in `android/app/src/main/AndroidManifest.xml`
  via `android:screenOrientation="portrait"` once the platform is added.
- The Python server in `python/` is no longer the runtime for the mobile
  build. It is preserved for the planned cloud/multiplayer phase.
