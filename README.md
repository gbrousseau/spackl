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

## Troubleshooting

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