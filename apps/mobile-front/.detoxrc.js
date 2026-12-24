/** @type {import('detox').DetoxConfig} */
module.exports = {
    testRunner: {
        args: {
            $0: 'jest',
            config: '../../mobile-front-e2e/jest.config.js',
        },
        jest: {
            setupTimeout: 120000,
        },
    },
    apps: {
        'ios.debug': {
            type: 'ios.app',
            binaryPath:
                'ios/build/Build/Products/Debug-iphonesimulator/OdProjectMobile.app',
            build: 'xcodebuild -workspace ios/OdProjectMobile.xcworkspace -scheme OdProjectMobile -configuration Debug -sdk iphonesimulator -destination "platform=iOS Simulator,name=iPhone 17 Pro,OS=26.4" -derivedDataPath ios/build',
        },
        'android.debug': {
            type: 'android.apk',
            binaryPath: 'android/app/build/outputs/apk/debug/app-debug.apk',
            build: 'cd android && ./gradlew assembleDebug assembleAndroidTest -DtestBuildType=debug',
        },
    },
    devices: {
        simulator: {
            type: 'ios.simulator',
            device: {
                type: 'iPhone 17 Pro',
            },
        },
        emulator: {
            type: 'android.emulator',
            device: {
                avdName: 'Pixel_7_API_36',
            },
        },
    },
    configurations: {
        'ios.sim.debug': {
            device: 'simulator',
            app: 'ios.debug',
        },
        'android.emu.debug': {
            device: 'emulator',
            app: 'android.debug',
        },
    },
};
