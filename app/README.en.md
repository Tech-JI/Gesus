# Gesus for Android

[简体中文](README.md) · [Device test notes in Chinese](AUDIT.md)

Gesus combines a mobile browser, a study planner and SJTU services. It uses Android System WebView and Material Design 3 components. It shares the desktop dashboard, calendar data and Canvas integrations.

| Home                                    | Tabs                                    | Classes                                          | Month                                        |
| --------------------------------------- | --------------------------------------- | ------------------------------------------------ | -------------------------------------------- |
| ![Light home](screenshots/home.png)     | ![Light tabs](screenshots/tabs.png)     | ![Week timetable](screenshots/schedule.png)      | ![Month](screenshots/calendar.png)           |
| ![Dark home](screenshots/home-dark.png) | ![Dark tabs](screenshots/tabs-dark.png) | ![Dark timetable](screenshots/schedule-dark.png) | ![Dark month](screenshots/calendar-dark.png) |

The screenshots use offline sample data at 360 × 780. The first launch uses Simplified Chinese on Chinese devices and English elsewhere. Choose **Me → Settings → Languages** to override it.

## Using the app

- **Plan** switches between a weekly agenda, classes and a month view. Swipe the date area to change the period. Dots mark days with events. Tap a date to see classes, deadlines and local tasks. Checking a local task never submits an assignment.
- **Tabs** opens the overview. Search by title or address, choose a grid or list, reopen a recently closed regular tab or tap **+** for a new home page. Session restore can reopen up to 32 eligible regular web addresses. It does not restore form fields or page history.
- **Me** contains your campus account, theme, bookmarks, history, downloads, reading list, extensions and settings. Search, refresh and navigation stay within reach while browsing.
- **Shortcut size** can be changed with **Edit** on the home page. Use the slider or the minus and plus buttons. Steps are 5%, ranging from 75% to 150% of the default 32 px. Labels and touch targets stay readable. Home, search and tab previews use the same local preference. [Compact layout](screenshots/home-compact.png) · [Size controls](screenshots/icon-size-dark.png)
- **Gestures** support pull-to-refresh at the top of Home and Plan. Pull down the Me header to dismiss it. Swipe right or left on the unfocused address bar to go back or forward. Web pages support inward edge swipes outside the system gesture area. Android Back dismisses overlays before navigating. With no history on the last tab it backgrounds Gesus.

## Sign in with My SJTU

Open **Me → Sign in with My SJTU** and review the consent screen. Gesus starts the university’s Canvas OpenID Connect flow and requests approval in the installed My SJTU app. Verify the request yourself. Return to the same tab to finish. An existing school session can go straight to Canvas. If the app is unavailable or you cancel, use the school’s web login.

The Android handoff follows [SJTU Running Man](https://github.com/JackyTJie/SJTURunningMan_Advanced_Edition/blob/main/apps/android/app/src/main/java/com/sjtu/runner/login/LoginActivity.kt). Only a foreground regular tab on the official jAccount login page can open the school app. The automatic attempt runs once per explicit sign-in request. Gesus checks the Canvas profile before reporting a connected account. It does not store your password.

Academics, registration, MyDegree and other portals may require separate sign-ins. Campus card and mail are opt-in. Disabling campus sync leaves website logins intact. Local files use Android’s document picker. There is no automatic device-to-device sync.

## Privacy and extensions

On Android 9 or later, tap the private segment or swipe right across the tab deck. Swipe left to return. Private tabs use a separate process and temporary WebView profile. They follow the device language and use a dark theme. Switching back to regular tabs keeps the private window alive. End the session or close the last private tab to discard it. Cleanup can be delayed after process termination. Private browsing does not conceal network traffic.

Private mode disables history, session restore, site thumbnails, campus sync, My SJTU handoff, extensions and file transfers. Regular mode supports Canvas Plus, Booking Plus, Project Plus, quick login and media tools. Only import trusted site scripts. A script can change pages and access signed-in content on its chosen site. Imports are disabled by default, limited to ten files of 128 KiB each and require one exact HTTPS host and `@grant none`. Login pages, internal pages, remote dependencies and wildcards are excluded. Chrome CRX packages and desktop background extensions are unsupported.

## Build and test

Use Node.js 22.12 or later, JDK 17 or 21, Android SDK 36 and a recent Android System WebView on Android 8.0 or newer. Set `JAVA_HOME` and `ANDROID_HOME`. From the repository root run

```sh
npm ci --prefix desktop
npm ci --prefix app
cd app
npm run check
./gradlew assemblePreview testDebugUnitTest
npm test -- --quick
```

The optimized, debug-signed preview is `build/outputs/apk/preview/Gesus-preview.apk` with application ID `org.techji.gesus.preview`. Check `adb devices -l` and match the model and serial first. Install with `adb -s <serial> install -r build/outputs/apk/preview/Gesus-preview.apk`.

Run `npm test` for the full offline viewport and language matrix. Use `CHROME_PATH` to select the browser and `SCREENSHOTS` to save screenshots. Run `./gradlew lintDebug checkApkSize` for lint and the unsigned release size check.

## Why the APK is about 1 MB

Android supplies the WebView engine and fonts. Compressed UI assets, calendar and PDF tools, and extensions account for most of the download. The APK also contains the compiled Kotlin code and Android resources. R8 removes unused code and resources. Desktop installers bundle the Chromium Embedded Framework (CEF), its language packs and separate desktop executables.

The download size excludes the shared WebView installation, site data, caches and memory used while browsing.

## GitHub Actions

[Android APK](../.github/workflows/android.yml) builds a preview on code pushes to `dev-app` and supports manual builds. CQ selects Android for relevant pull requests and pushes to `main`. Download the single APK from the `android-preview` artifact within five days. Different CI runs can use different debug keys, so a preview may be unable to replace an existing installation.

Tagged releases use the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. With no secrets, desktop publishing continues alone. Partial signing configuration stops the release. The signed Android package joins the existing release manifest and checksums.

The size limit is 1.5 MiB. The current APK has no native libraries. Future native libraries are restricted to `arm64-v8a` and `armeabi-v7a` in the same APK.
