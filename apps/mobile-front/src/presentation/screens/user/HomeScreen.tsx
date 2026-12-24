import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { useAuth } from '../../hooks/useAuth';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AppStackParamList } from '../../../infrastructure/navigation/navigation';

type Props = NativeStackScreenProps<AppStackParamList, 'Home'>;

export function HomeScreen({ navigation }: Props) {
    const { user, logout } = useAuth();

    return (
        <View testID="home-screen" style={styles.container}>
            <Text variant="headlineMedium" style={styles.title}>
                Bienvenue, {user?.firstName} !
            </Text>

            <Text variant="bodyLarge" style={styles.subtitle}>
                {user?.email}
            </Text>

            <View style={styles.actions}>
                <Button
                    testID="home-profile-button"
                    mode="contained"
                    onPress={() => navigation.navigate('Profile')}
                    style={styles.button}
                >
                    Mon profil
                </Button>

                <Button
                    testID="home-logout-button"
                    mode="outlined"
                    onPress={logout}
                    style={styles.button}
                >
                    Déconnexion
                </Button>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 24, justifyContent: 'center' },
    title: { textAlign: 'center', marginBottom: 8 },
    subtitle: { textAlign: 'center', marginBottom: 32, opacity: 0.7 },
    actions: { gap: 12 },
    button: { marginVertical: 4 },
});
