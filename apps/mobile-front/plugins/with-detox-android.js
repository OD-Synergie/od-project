const fs = require('fs');
const path = require('path');
const {
    withAppBuildGradle,
    withDangerousMod,
    withProjectBuildGradle,
} = require('expo/config-plugins');

// Detox 20 a besoin de :
//  - testBuildType (pilote `assembleAndroidTest -DtestBuildType=debug`)
//  - testInstrumentationRunner AndroidJUnitRunner
//  - androidTestImplementation com.wix:detox:+ (AAR prebuilt full flavor livré
//    dans node_modules/detox/Detox-android)
//  - Le repo Maven local node_modules/detox/Detox-android dans le root
//    build.gradle (le RN CLI autolinking le configurait auto, expoAutolinking
//    ne le fait pas).
//  - androidx.test:core 1.6.1+ : versions transitives plus anciennes déclarent
//    InstrumentationActivityInvoker$* sans android:exported, refusé par AGP 8+.
//  - DetoxTest.kt côté app/src/androidTest/ : harness JUnit qui appelle
//    Detox.runTests(activity). Sans lui, am instrument ne trouve aucune
//    méthode @Test et la connexion Detox ↔ host n'est jamais établie.
// Expo prebuild repart d'un build.gradle / settings.gradle vierges à chaque
// run — sans ce plugin, `pnpm test:e2e:android:build` casse après prebuild.

function injectDetoxDefaultConfig(gradle) {
    if (gradle.includes('testBuildType')) return gradle;
    return gradle.replace(
        /(\n\s*)defaultConfig\s*\{\s*\n/,
        `$1defaultConfig {\n` +
            `        testBuildType System.getProperty('testBuildType', 'debug')\n` +
            `        testInstrumentationRunner 'androidx.test.runner.AndroidJUnitRunner'\n`,
    );
}

function injectDetoxDependencies(gradle) {
    if (gradle.includes('com.wix:detox')) return gradle;
    return gradle.replace(
        /(\ndependencies\s*\{\s*\n)/,
        `$1    // Detox E2E tests : AAR prebuilt depuis node_modules/detox/Detox-android (cf. root build.gradle).\n` +
            `    androidTestImplementation('com.wix:detox:+')\n` +
            `    androidTestImplementation 'junit:junit:4.13.2'\n` +
            `    androidTestImplementation 'androidx.test:core:1.6.1'\n` +
            `    androidTestImplementation 'androidx.test:runner:1.6.2'\n` +
            `    androidTestImplementation 'androidx.test:rules:1.6.1'\n\n`,
    );
}

function injectDetoxMavenRepo(gradle) {
    if (gradle.includes('node_modules/detox/Detox-android')) return gradle;
    return gradle.replace(
        /(allprojects\s*\{\s*\n\s*repositories\s*\{\s*\n)/,
        `$1    // Repo Maven local pour Detox (AAR prebuilt livré dans le npm package).\n` +
            `    maven { url("$rootDir/../node_modules/detox/Detox-android") }\n`,
    );
}

function detoxTestKtContents(packageName) {
    return (
        `package ${packageName}\n\n` +
        `import androidx.test.ext.junit.runners.AndroidJUnit4\n` +
        `import androidx.test.filters.LargeTest\n` +
        `import androidx.test.rule.ActivityTestRule\n` +
        `import com.wix.detox.Detox\n` +
        `import org.junit.Rule\n` +
        `import org.junit.Test\n` +
        `import org.junit.runner.RunWith\n\n` +
        `// Harness JUnit côté Android : Detox a besoin d'au moins une méthode @Test dans\n` +
        `// le test APK pour déclencher son runtime. Pont entre AndroidJUnitRunner et Detox.\n` +
        `// La logique vit dans mobile/e2e/*.test.ts (partagée iOS/Android).\n` +
        `@RunWith(AndroidJUnit4::class)\n` +
        `@LargeTest\n` +
        `class DetoxTest {\n` +
        `    @Rule\n` +
        `    @JvmField\n` +
        `    val mActivityRule = ActivityTestRule(MainActivity::class.java, false, false)\n\n` +
        `    @Test\n` +
        `    fun runDetoxTests() {\n` +
        `        Detox.runTests(mActivityRule)\n` +
        `    }\n` +
        `}\n`
    );
}

module.exports = function withDetoxAndroid(config) {
    config = withAppBuildGradle(config, (mod) => {
        let contents = mod.modResults.contents;
        contents = injectDetoxDefaultConfig(contents);
        contents = injectDetoxDependencies(contents);
        mod.modResults.contents = contents;
        return mod;
    });
    config = withProjectBuildGradle(config, (mod) => {
        mod.modResults.contents = injectDetoxMavenRepo(mod.modResults.contents);
        return mod;
    });
    config = withDangerousMod(config, [
        'android',
        async (cfg) => {
            const pkg = cfg.android?.package;
            if (!pkg) return cfg;
            const dir = path.join(
                cfg.modRequest.platformProjectRoot,
                'app/src/androidTest/java',
                ...pkg.split('.'),
            );
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(
                path.join(dir, 'DetoxTest.kt'),
                detoxTestKtContents(pkg),
            );
            return cfg;
        },
    ]);
    return config;
};
