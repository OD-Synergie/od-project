// Setup global des tests RNTL (chargé après l'environnement Jest).
//
// axios.ts vérifie EXPO_PUBLIC_API_URL au chargement du module et throw si
// absent. On fournit une URL factice pour que tout test important (même
// transitivement) le client axios se charge sans crash.
process.env.EXPO_PUBLIC_API_URL ||= 'http://localhost:3001/api';

// AsyncStorage est un module natif, absent sous Jest : on charge le mock en
// mémoire fourni par le paquet (cf. infrastructure/storage/fresh-install.ts).
jest.mock('@react-native-async-storage/async-storage', () =>
    require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
