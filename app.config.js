export default {
  expo: {
    name: 'Spackl',
    slug: 'spackl-app',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/images/adaptive-icon.png',
    scheme: 'spackl',
    userInterfaceStyle: 'automatic',
    newArchEnabled: true,
    owner: 'gbrousseau',
    plugins: [
      'expo-router',
      'expo-web-browser',
      '@react-native-google-signin/google-signin',
      [
        'expo-notifications',
        {
          icon: './assets/images/notification-icon.png',
          color: '#0891b2',
        },
      ],
    ],
    notification: {
      icon: './assets/images/notification-icon.png',
      color: '#0891b2',
      iosDisplayInForeground: true,
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'com.spackl.app',
      googleServicesFile: process.env.GOOGLE_SERVICES_PLIST || './GoogleService-Info.plist',
      infoPlist: {
        UIBackgroundModes: ['remote-notification'],
      },
    },
    android: {
      package: 'com.hammer.spacklapp',
      googleServicesFile: process.env.GOOGLE_SERVICES_JSON || './google-services.json',
      versionCode: 1,
      adaptiveIcon: {
        foregroundImage: './assets/images/adaptive-icon.png',
        backgroundColor: '#0891b2',
      },
      permissions: [
        'CAMERA',
        'READ_EXTERNAL_STORAGE',
        'WRITE_EXTERNAL_STORAGE',
        'ACCESS_COARSE_LOCATION',
        'ACCESS_FINE_LOCATION',
        'READ_CONTACTS',
        'WRITE_CONTACTS',
        'READ_CALENDAR',
        'WRITE_CALENDAR',
        'INTERNET',
        'RECEIVE_BOOT_COMPLETED',
        'NOTIFICATIONS',
        'VIBRATE',
      ],
    },
    web: {
      bundler: 'metro',
      output: 'static',
      favicon: './assets/images/favicon.png',
    },
    experiments: {
      typedRoutes: true,
      tsconfigPaths: true,
    },
    updates: {
      enabled: true,
      fallbackToCacheTimeout: 0,
      url: 'https://u.expo.dev/b8838a7f-18f1-465c-a19b-e0ca63a2eafd',
    },
    runtimeVersion: {
      policy: 'appVersion',
    },
    extra: {
      eas: {
        projectId: 'b8838a7f-18f1-465c-a19b-e0ca63a2eafd',
      },
    },
  },
};