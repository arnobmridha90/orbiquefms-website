# The Orbique FMS phone app

Orbique FMS is an installed app on Android phones (and on iPhones once the Apple account is set up), built the same
way as the Orbique PMS app: [Capacitor](https://capacitorjs.com/) around the staff app.

- **One app for every company.** Staff sign in and their account decides the company, as on the website.
- **Its screens come from the website** (`https://app.orbiquefms.com/s/`, `capacitor.config.json` `server.url`), so
  every change to FMS reaches phones the next time the app opens, with nothing to install. Without internet it shows
  `www/offline.html` with a Try again button.
- **Inside the app** (`app/s/native/bridge.js`, loaded by `app/s/index.html` only in the app):
  - Share opens the phone's share sheet, with files (invoices, receipts, statements).
  - Download on a document opens Android's print screen: choose **Save as PDF** (or a printer).
  - WhatsApp, phone calls, email and maps open those apps; other websites open in an in-app browser.
  - Taking a photo opens the camera app; choosing one opens the photo picker. Voice notes use the microphone.
  - The Android back button closes the open sheet first, then goes back through the pages.
  - Phone notifications through Firebase (see below); tapping one opens what it is about.
  - Updates: when a newer APK is on the `android-app` release, the app offers it (Update / Later) and installs it.

## Installing on Android

Staff open **https://app.orbiquefms.com/s/orbique-fms.apk** on the phone (also linked from More › Install app). That
address sends them to the newest build on this repository's `android-app` release.

1. Open the address in Chrome. If Chrome warns about the file, tap **Download anyway**.
2. Open the file. The first time, Android asks to allow installs from Chrome: **Settings**, **Allow from this source**,
   back, **Install**.
3. If Play Protect does not know the app: **More details**, **Install anyway**.
4. Open **Orbique FMS**, sign in, allow notifications.

The first Orbique FMS app (a Chrome window, version 1) is replaced in place: the new app has the same name and key, so it
installs over it. People sign in once more.

## Phone notifications (Firebase)

The browser's web push does not reach an installed app, so the app uses Firebase Cloud Messaging, like Orbique PMS.
Until both parts below are done the app works fully but shows "This version of the app cannot show phone
notifications yet" on More › Notifications.

1. **Firebase project.** On console.firebase.google.com open the Firebase project (the PMS one can be reused, or make
   one for FMS), **Project settings**, **Your apps**, **Add app**, **Android**. Package name: `com.orbique.fms`,
   nickname `Orbique FMS`. Download **google-services.json** and put it at `mobile/android/app/google-services.json`
   (it is not secret: every copy of the app contains it). The next build turns notifications on.
2. **Server key.** In the same project: **Project settings**, **Service accounts**, **Generate new private key**. In
   Vercel, project **orbique-fms-demo**, **Settings**, **Environment Variables**, add `FIREBASE_SERVICE_ACCOUNT` with
   the whole file's text (Production), then redeploy. Treat it like a password.

How it works: after sign-in the app asks once to allow notifications and saves the phone's Firebase token in
`push_subs` as `fcm:<token>` (same table and same rules as a browser's push address). The database trigger
`records_push` sends the same messages as before to `/api/notify`, which sends `fcm:` rows through
`app/api/_fcm.js` (FCM HTTP v1) and the rest as web push. Signing out removes the phone's row.

## Building

GitHub Actions, workflow **Phone app** (`.github/workflows/phone-app.yml`), runs when `mobile/` changes:

| Job | What it does |
|---|---|
| Android build | `npm ci`, `npx cap sync android`, `./gradlew assembleBeta` (release build, not debuggable), checks the signature; artifact `orbique-fms-android` |
| Android emulator check | installs the APK on an Android 15 emulator, opens it, screenshots at 15/30/45 s, fails on a crash or if the app's own plugins did not load |
| Publish the Android app | `main` only: moves the `android-app` release to this build ("Android app build N") with `Orbique-FMS.apk` |
| iPhone build | simulator build (artifact `orbique-fms-ios-simulator`); on `main` with the App Store Connect secrets, uploads to TestFlight |

Build numbers are run number × 100 + attempt (run 3 is 301), so each build is newer than the last.

**Signing key.** New builds only install over the old app when they are signed with the same key. Until the secrets
`FMS_ANDROID_KEYSTORE_BASE64`, `FMS_ANDROID_KEYSTORE_PASSWORD`, `FMS_ANDROID_KEY_ALIAS` and `FMS_ANDROID_KEY_PASSWORD`
exist, CI signs with the first FMS app's key (`android/app/demo-signing.jks`, public in this repository) so the new app
installs over the old one. Moving to a private key later means everyone uninstalls once and installs again.

Locally (needs Node 22, Java 21 and the Android SDK): `cd mobile && npm ci && npx cap sync && cd android && ./gradlew assembleDebug`.

After changing the Capacitor versions in `package.json`: `npm install && npm run web` (rewrites
`app/s/native/capacitor.js`) and `npx cap sync`. Icons and splash screens: `npm run assets` (`scripts/assets.py`).

## iPhone

The iPhone project (`ios/`) is ready, but an installed iPhone app only reaches phones through TestFlight or the App
Store, which needs an **Apple Developer Program** membership (US$99 a year, as an organisation with Orbique's D-U-N-S
number). Until then iPhone staff keep using Safari › Share › **Add to Home Screen**, which already opens full screen
and gets notifications (iOS 16.4 or newer).

Once the account exists: register the bundle ID `com.orbique.fms`, create the app in App Store Connect, make an App
Store Connect API key (Admin) and add the repository secrets `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`,
`APP_STORE_CONNECT_KEY_P8_BASE64` and `APPLE_TEAM_ID` (same steps as Orbique PMS's docs/MOBILE.md, "iPhone testing with
TestFlight"). Each build of `main` then goes to TestFlight. iPhone notifications in the app also need an Apple push key
added to the Firebase project.
