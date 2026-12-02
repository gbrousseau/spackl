# Spackl

Spackl is a cross-platform mobile application built with Expo and React Native. It enables users to manage contacts, share calendars, and collaborate efficiently. The app supports both iOS, Android, and Web platforms, leveraging Expo's powerful ecosystem and Firebase for backend services.

## Features

- Contact management with search and group support
- Calendar sharing and event management
- Real-time updates using Firebase
- Expo Router for navigation
- Platform-specific optimizations (iOS, Android, Web)
- Modern UI with theming and dark mode
- Push notifications and SMS invites
- Integration with device features (contacts, calendar, haptics, etc.)

## Installation

1. **Clone the repository:**
   ```bash
   git clone <your-repo-url>
   cd spackl
   ```

2. **Install dependencies:**
   ```bash
   npm install
   # or
   yarn install
   ```

3. **Set up environment variables:**
   - Copy `.env.example` to `.env` and fill in your Firebase and other API keys as needed.

## Usage

### Test on iOS and Android

This app uses native modules, including Google Sign-In, so install a **development build** on each device. Expo Go cannot run the complete app. Set the Firebase and platform-specific Google client IDs in `.env` using `.env.example` as a guide. The Android application ID is `com.hammer.spacklapp`, matching the Android app registered in `google-services.json`; iOS uses `com.spackl.app`.

For physical devices on the same Wi-Fi network as your computer:

```bash
npm start
```

Open the installed development build and scan the QR code. If LAN discovery fails, run `npm run dev:tunnel` to use tunnel mode instead. Rebuild the development client after changing native packages or app configuration.

- **Android:** With Android SDK and a connected device (`adb devices`) or running emulator, run `npx expo prebuild --platform android --no-install` once to apply native config changes, then `npm run android` to build and install locally. Alternatively run `npm run eas:build:android:dev` to build an installable APK with EAS, then install it on your device.
- **iOS:** On macOS with Xcode, run `npm run ios` for a simulator or configured device. From Linux, use `npm run eas:build:ios:dev` for an EAS development build; installing on a physical iPhone requires Apple signing credentials and device registration. There is no local iOS simulator on Linux.

The `build:android` and `build:ios` scripts export JavaScript bundles only; they do not create installable apps. On macOS, use `npx expo prebuild --platform ios --no-install` before the first local iOS build or after native config changes. `npm run prebuild` regenerates native projects with `--clean`, so only use it when you explicitly intend to replace generated native files.

For USB-only Android testing with an already installed development build, stop
any existing Metro server, then run:

```bash
adb reverse tcp:8081 tcp:8081
node --dns-result-order=ipv4first node_modules/expo/bin/cli start --dev-client --localhost --port 8081
```

Open `http://127.0.0.1:8081` in the development client's server URL field. Keep
Metro running and the phone connected. Repeat `adb reverse` after reconnecting.
IPv4-first resolution avoids binding Metro only to `::1` on hosts where the USB
forwarder needs IPv4 localhost.

### Web Support

```bash
npm run web
# or
yarn web
```

## Development

- **Expo Router** is used for navigation. See the `/app` directory for route structure.
- **Firebase** is used for authentication, data storage, and notifications. Configure your Firebase project in `firebaseConfig.ts`.
- **Ngrok** can be used for tunneling if you need to test webhooks or external integrations.
- **TypeScript** is used throughout the project for type safety.

### Stabilization checks (Android first)

```bash
npm run typecheck
npm test -- --runInBand
npm run lint
```

ESLint uses the flat configuration required by ESLint 9. Existing lint errors
(including explicit `any` types and unescaped JSX text) remain visible; they are
not disabled or suppressed to produce a passing result. Jest uses React Native's
mocked fetch to avoid loading Expo's native fetch module during test teardown.

Firebase Auth persistence is the only session authority. The app waits for its
initial callback before redirecting, and authenticated contact/invitation links
and public legal pages remain accessible. The legacy JSON session cache is
discarded. Authentication no longer requests phone-state or contacts permissions
or invents a phone number from device metadata. Phone verification is not yet
implemented.

The contacts provider waits for sign-in before requesting access. Denied access
or load failures show an error instead of sample people; enable access in device
settings and retry. Browser contact access is explicitly unsupported.

Before calling this phase device-validated, use a development build and disposable
test data to check on Android:

- Cold-start signed out, then sign in and restart the app; the session should
  restore without a login-screen redirect.
- Open contact/invitation detail screens and legal pages; they should not bounce
  back to the calendar. Legal pages must also work during registration.
- Deny contacts access; sign-in must still work. Enable access in Android Settings,
  then retry contact loading; only actual device contacts should appear.
- Cancel Google sign-in; remain on the sign-in screen with an error.
- Sign out, restart, and confirm the previous account is not restored.
- Reopen the app and change notification preferences; initialization should not
  repeat continuously.

This phase does not change the Firebase schema, repair calendar synchronization,
or make calendar sharing safe for an external beta.

### Step 2: canonical Firebase storage

The current app uses schema version 2:

| Path | Purpose |
| --- | --- |
| `users/{uid}` | Private account profile; group membership is not duplicated here |
| `users/{uid}/events/{eventId}` | One private event per stable, generated cloud ID |
| `invitations/{eventId}_{encodedRecipientKey}` | One invitation per event and delivery identity |
| `users/{uid}/groups/{groupId}` | Private groups with persisted member contact snapshots |
| `users/{uid}/devices/{installationId}/eventMappings/{eventId}` | This installation's native event/calendar IDs |

Events store an owner UID, revision, timestamps, organizer, details and attendees.
Dates are Firestore Timestamps in storage and JavaScript Dates in service results.
Native event IDs never double as cloud event IDs. Organizer event/invitation
writes and newly created organizer mappings commit together in a transaction.
Concurrent stale event edits fail explicitly rather than overwriting a newer revision.

Invitations contain the details of the specific invited event, not access to the
organizer's other events. Delivery uses a matched UID when available, otherwise
an email address, otherwise an explicit international phone number (`+country
code`); local-only numbers are not assigned an assumed country. Reading an
email/phone invitation requires the corresponding verified Firebase Auth claim.
Step 3 adds email verification and opt-in exact-email discovery (see below).
An unverified email/password account can create events and groups,
but cannot receive invitations addressed only to its email.

There are at most 100 invitees per event, allowing one atomic write. Repeated
addresses produce one invitation. Organizer edits preserve RSVP fields; removing
an attendee or deleting an event marks the invitation cancelled. Deleted events
remain as cancellation tombstones for future synchronization. A normal repeated
invitation acceptance updates its device mapping instead of creating another
native event. Calendar failures after a cloud change are reported as partial
success and can be retried; this is not yet a durable offline synchronization
queue or automatic propagation of organizer changes to other phones.

Group members reload from their stored snapshots. Contact IDs remain local
address-book IDs; discovered account UIDs are separate. Group changes no longer
silently rewrite old event recipients; group invitation selection is Step 6.
The unused, conflicting calendar-sync writer was removed; reliable foreground
synchronization is Step 5, not an enabled feature of this phase.

As agreed for development, legacy test records are left in place, not migrated
or deleted. Old top-level event arrays and invitation arrays are not read by
the new app. Unversioned groups are ignored. Both legacy sharing interfaces
are disabled, and the new rules deny old sharing paths. No availability data
is published until the busy/free-only replacement is implemented in Step 4.
Existing rules must be replaced for these authorization changes to take effect:

```bash
npm run firebase:deploy:rules
```

Deploy these rules together with this app version; old builds use incompatible
storage paths. No composite indexes are required by the current owner-scoped
and single-delivery-field queries.

Additional validation:

```bash
npm run typecheck
npm test -- --runInBand
npm run test:rules
```

The rules tests use only the `demo-spackl` Firestore emulator on localhost port
8185, not the configured live Firebase project. The current emulator requires
Java 21 or newer; keep the Android build's Java 17 configuration unchanged. For
example, on Linux with the system Java 21 installation:

```bash
JAVA_HOME=/usr/lib/jvm/java-21-openjdk PATH=/usr/lib/jvm/java-21-openjdk/bin:$PATH npm run test:rules
```

After deploying the rules, test with new disposable records on Android:

- Create an event without invitees; reopen it from the phone calendar, edit it,
  restart the app, and delete it. Confirm the phone calendar reflects each action.
- Edit that same event twice, including after creating a different event. Its
  title, dates, notes, and typed location must persist without creating duplicates.
- Try saving an event whose end is at or before its start. The form must retain
  your input and show "Check event details", not a development error overlay.
- Open Contacts > Manage Groups to create a group. Open it to rename it or add
  and remove members. Restart the app and confirm its name and members persist.
  Delete a disposable group using the confirmation dialog; this must not remove
  device contacts or existing event invitations. A contact profile's Add to Group
  action remains available as another way to assign membership.
- Switch accounts and confirm group state from the previous account is cleared.
- Contacts and Settings must explain that calendar sharing is temporarily disabled.

### Step 3: verified email and opt-in contact discovery

- Settings > Email Verification & Contact Discovery sends a Firebase verification
  email. Open its link, return to the app, and select Check Verification. Returning
  to this screen also refreshes the Firebase user and forces fresh authorization
  claims, so email invitations become available without signing out.
- Discovery is off by default. Enabling it publishes only the verified email and
  account UID at `emailDirectory/{emailKey}`. Keys lowercase the email and escape
  percent signs and slashes. Only the verified owner can publish or remove their
  entry. Other verified users can perform exact document lookups; collection lists,
  including filtered queries, are denied. This is not calendar-sharing permission.
- Contacts > Find Spackl contacts asks permission before looking up the device
  contacts' emails in Firebase. Names, phone numbers, and calendar data are not
  uploaded. All available email fields are checked; matched contacts show On Spackl.
  Ambiguous multi-account contacts are marked rather than choosing an arbitrary UID.
  Newly selected matched invitees use the account UID; existing UID invitees retain
  that identity when edited.
- Matching uses fresh server reads, not cached directory entries. Use Find Spackl
  contacts again after discovery settings change or after refreshing device contacts.
  Turning discovery off does not cancel existing invitations.
- SMS verification and phone matching are deferred. Exact email lookup is not
  rate-limited by these rules: verified users can guess addresses, so this is suitable
  only for a controlled beta until server-side abuse protection/App Check is added.
  Account deletion or email changes outside the app need directory cleanup by an
  administrator; those account-management flows are not implemented yet.

Deploy the updated rules before testing discovery (`npm run firebase:deploy:rules`).
On two disposable accounts:

1. Send and complete email verification on each phone. Check Verification must
   show Email verified; failed sends must not claim success.
2. Enable discovery on one account, add its email to the other phone's contacts,
   refresh contacts, and run Find Spackl contacts. Confirm On Spackl appears.
3. Disable discovery, repeat matching, and confirm the badge disappears.
4. Send an invitation to the verified recipient, accept it, and confirm it appears
   once in the recipient's native calendar. Reopen/edit it on the organizer's phone
   and confirm the recipient's UID is not replaced. Automatic phone propagation
   of organizer changes remains Step 5.

## Troubleshooting

- If the USB development app is not picking up JavaScript changes, confirm Metro is running on port 8081, restore USB forwarding, and reconnect explicitly to that server:
  ```bash
  curl --fail http://127.0.0.1:8081/status
  adb reverse tcp:8081 tcp:8081
  adb shell am start -W -a android.intent.action.VIEW \
    -d 'exp+spackl-app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081' \
    com.hammer.spacklapp
  ```
  Reopen the event after reconnecting. Do not save an unexpectedly blank form over an existing event. JavaScript-only changes do not require a native rebuild.
- If contact loading reports that `getContactsAsync` imported from `expo-contacts` is deprecated, reload the current JavaScript bundle. Existing contact flows use `expo-contacts/legacy`, matching their API; the SDK's root export throws instead of running this legacy method. Tests reject accidental use of the root legacy method.
- If Android compilation reports Kotlin metadata incompatibility in the React Native or Expo Gradle plugins, use the Gradle wrapper version expected by the installed React Native tooling. The current wrapper is pinned to 9.3.1; upgrading Gradle independently to 9.7.1 introduces Kotlin libraries the plugin compiler cannot read. Do not bypass this with metadata-check suppression flags.
- If Expo cannot find a USB device even though `adb devices -l` lists it, use the device name shown by Expo with `npm run android -- --device <device-name>`, or omit `--device` when only one device is connected.
- If Google Sign-In returns `DEVELOPER_ERROR` (code 10), verify the Android OAuth client matches `com.hammer.spacklapp` and the certificate signing the installed build. For a local debug build, obtain its fingerprints with `keytool -list -v -keystore android/app/debug.keystore -storepass android -alias androiddebugkey`. Register the SHA-1/SHA-256 in the Firebase Android app settings, verify Google authentication is enabled and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` is a Web OAuth client, then download an updated `google-services.json` and rebuild. EAS-signed and Play-signed builds can use different certificates and need their corresponding fingerprints registered too.
- If Android reports `spawn ~/Android/Sdk/platform-tools/adb ENOENT`, install Android SDK platform-tools, platform 36, build-tools 36.0.0, and NDK 27.1.12297006. Expo uses `ANDROID_HOME` (or `ANDROID_SDK_ROOT`), falling back to `~/Android/Sdk` on Linux. Check `~/Android/Sdk/platform-tools/adb version` and `adb devices -l` before running `npm run android`; a connected device or running emulator is still required.
- If Firestore reports `Missing or insufficient permissions`, deploy the checked-in rules to the configured Firebase project with `npm run firebase:deploy:rules`. The default Firebase CLI project in `.firebaserc` must match `EXPO_PUBLIC_FIREBASE_PROJECT_ID` in `.env`.
- If you encounter dependency or compatibility issues, ensure your dependencies match the versions in `package.json`.
- Clear caches with:
  ```bash
  npx expo start -c
  ```
- For web issues, ensure `react-native-web` and related packages are installed.
- For Firebase issues, check your `.env` configuration.

## Contributing

1. Fork the repository
2. Create a new branch (`git checkout -b feature/your-feature`)
3. Commit your changes
4. Push to your branch and open a Pull Request

## License

MIT

---

For more information, see the Expo and React Native documentation.