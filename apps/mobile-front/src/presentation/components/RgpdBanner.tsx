import React, { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Portal, Text, Button } from 'react-native-paper';
import { useAuth } from '../hooks/useAuth';
import { updateRgpdConsent } from '../../infrastructure/api/users.api';
import { UserRole } from '../../types/auth';

/**
 * Bannière de consentement RGPD globale — équivalent mobile du `RgpdModal` web.
 *
 * Montée au-dessus de toute la navigation (via Paper `Portal`), elle s'affiche
 * sur CHAQUE écran tant qu'un USER authentifié n'a pas consenti — et pas
 * seulement dans l'écran Profil. Cible : USER (pas ADMIN) sans consentement.
 */
export function RgpdBanner() {
    const { user, isAuthenticated, refresh } = useAuth();
    // Fermée manuellement (clic « J'ai compris ») — masque instantanément le
    // temps que refresh() propage le consentement.
    const [dismissed, setDismissed] = useState(false);
    // Reveal différé (anti-flash au chargement).
    const [delayElapsed, setDelayElapsed] = useState(false);

    const eligible =
        isAuthenticated &&
        !!user &&
        user.role === UserRole.USER &&
        !(user.userInfos?.rgpdConsent ?? false);

    useEffect(() => {
        if (!eligible) {
            setDelayElapsed(false);
            return;
        }
        const id = setTimeout(() => setDelayElapsed(true), 500);
        return () => clearTimeout(id);
    }, [eligible]);

    async function handleAccept() {
        setDismissed(true);
        try {
            await updateRgpdConsent(true);
            await refresh();
        } catch {
            // Échec : on ré-affiche la bannière (le consentement n'est pas posé).
            setDismissed(false);
        }
    }

    if (!eligible || !delayElapsed || dismissed) return null;

    return (
        <Portal>
            <View style={styles.banner} testID="rgpd-modal">
                <Text style={styles.text}>
                    Nous utilisons uniquement des cookies techniques
                    (authentification, sécurité). Aucun cookie marketing. Vos
                    données ne sont jamais revendues.
                </Text>
                <Button
                    mode="contained"
                    onPress={handleAccept}
                    testID="rgpd-accept-button"
                >
                    J'ai compris
                </Button>
            </View>
        </Portal>
    );
}

const styles = StyleSheet.create({
    banner: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        padding: 16,
        gap: 12,
        backgroundColor: '#fff',
        borderTopWidth: 3,
        borderTopColor: '#6200ee',
        elevation: 8,
    },
    text: { fontSize: 13, lineHeight: 18 },
});
