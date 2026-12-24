import type { ConfigContext, ExpoConfig } from 'expo/config';

// Variante de build (convention Expo) : lue au prebuild, jamais embarquée dans
// l'app. Absente = dev (simulateurs, Detox) ; un build de production doit
// définir APP_VARIANT=production.
const isProductionBuild = process.env.APP_VARIANT === 'production';

export default ({ config }: ConfigContext): ExpoConfig => ({
    ...config,
    name: 'OdProjectMobile',
    slug: 'od-project-mobile',
    version: '1.0.0',
    orientation: 'portrait',
    scheme: 'odprojectmobile',
    newArchEnabled: true,
    ios: {
        bundleIdentifier: 'com.odprojectmobile',
        buildNumber: '1',
        supportsTablet: false,
        infoPlist: {
            CFBundleDisplayName: 'OD Project Mobile',
            CADisableMinimumFrameDurationOnPhone: true,
            NSAppTransportSecurity: {
                NSAllowsArbitraryLoads: false,
                // HTTP vers le réseau local (back de dev sur localhost / IP du
                // LAN) : dev uniquement. En production, HTTPS partout.
                NSAllowsLocalNetworking: !isProductionBuild,
            },
        },
    },
    android: {
        package: 'com.odprojectmobile',
        versionCode: 1,
        allowBackup: false,
        permissions: ['android.permission.INTERNET'],
        // Cleartext HTTP (localhost / 10.0.2.2) : Expo SDK 58 l'active automatiquement
        // dans `android/app/src/debug/AndroidManifest.xml` pour les builds de dev.
        // Pas besoin de l'activer dans le manifest release.
    },
    plugins: ['expo-secure-store', './plugins/with-detox-android'],
});
