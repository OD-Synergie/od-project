import { registerRootComponent } from 'expo';
import { App } from './src/App';

// registerRootComponent enregistre l'app sous le nom 'main' attendu par
// l'AppDelegate (iOS) et MainApplication (Android) générés par expo prebuild.
registerRootComponent(App);
