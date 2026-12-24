import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';

/**
 * Serveur injoignable au démarrage : la session est peut-être encore valide,
 * on propose de réessayer plutôt que de redemander une connexion.
 */
export function SessionUnavailableScreen({ onRetry }: { onRetry: () => void }) {
    return (
        <View testID="session-unavailable" style={styles.container}>
            <Text variant="bodyLarge" style={styles.text}>
                Le service est momentanément indisponible. Vérifiez votre
                connexion.
            </Text>
            <Button
                testID="session-retry-button"
                mode="contained"
                onPress={onRetry}
            >
                Réessayer
            </Button>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 24,
    },
    text: { textAlign: 'center', marginBottom: 16 },
});
