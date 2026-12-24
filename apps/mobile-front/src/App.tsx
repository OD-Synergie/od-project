import React, { type ComponentProps } from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { PaperProvider } from 'react-native-paper';
import { ErrorProvider } from './presentation/providers/ErrorProvider';
import { StorageProvider } from './presentation/providers/StorageProvider';
import { AuthProvider } from './presentation/providers/AuthProvider';
import { RgpdBanner } from './presentation/components/RgpdBanner';
import { RootNavigator } from './infrastructure/navigation/navigation';
import { secureStorage } from './infrastructure/storage/secure-store.storage';

// Initialise l'instance Axios mobile + enregistre dans le client partagé
import './infrastructure/api/axios';

// Branche react-native-paper sur @expo/vector-icons : Paper a
// besoin d'un IconComponent explicite pour rendre ses icônes.
const paperSettings = {
    icon: (props: ComponentProps<typeof MaterialCommunityIcons>) =>
        React.createElement(MaterialCommunityIcons, props),
};

export function App() {
    return (
        <PaperProvider settings={paperSettings}>
            <ErrorProvider>
                <StorageProvider storage={secureStorage}>
                    <AuthProvider storage={secureStorage}>
                        <RootNavigator />
                        <RgpdBanner />
                    </AuthProvider>
                </StorageProvider>
            </ErrorProvider>
        </PaperProvider>
    );
}
