import { device } from 'detox';
import { config as loadEnv } from 'dotenv';
import { resolve } from 'path';

// Même fichier que celui lu par Metro en dev (`.env.development`), `.env` en repli
// (dotenv n'écrase pas une variable déjà définie : le premier fichier l'emporte).
const MOBILE_FRONT = resolve(__dirname, '../../apps/mobile-front');
loadEnv({
    path: [
        resolve(MOBILE_FRONT, '.env.development'),
        resolve(MOBILE_FRONT, '.env'),
    ],
});

const apiUrl = process.env.EXPO_PUBLIC_API_URL;
if (!apiUrl) {
    throw new Error(
        'EXPO_PUBLIC_API_URL manquant dans apps/mobile-front/.env.development (ou .env)',
    );
}
const port = Number(new URL(apiUrl).port);
if (!port) {
    throw new Error(`API_URL ne contient pas de port : ${apiUrl}`);
}

// Sur Android emulator, redirige localhost:<port> vers la machine hote.
// No-op sur iOS (le simulator partage deja le reseau de l'hote).
// Metro (8081) doit aussi etre forwarde : `expo start` ne le fait pas (vs RN CLI
// qui le faisait automatiquement), et Detox ne passe pas par le CLI Expo.
export async function setupAndroidPortForwarding(): Promise<void> {
    await device.reverseTcpPort(port);
    await device.reverseTcpPort(8081);
}
