import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import {
    Button,
    Card,
    Dialog,
    Portal,
    RadioButton,
    Text,
    TextInput,
} from 'react-native-paper';
import { setTwoFactor } from '../../../infrastructure/api/auth.api';
import type { TwoFactorMethod } from '../../../types/auth';

interface TwoFactorSectionProps {
    /** Second facteur exigé à la connexion (état effectif renvoyé par /me). */
    enabled: boolean;
    /** Administrateur : obligatoire, non modifiable. */
    mandatory: boolean;
    /** Méthode appliquée à la connexion (le TOTP n'existe que pour un admin). */
    method?: TwoFactorMethod;
    /** Appelé après un changement enregistré (rechargement du profil). */
    onChanged: () => Promise<void> | void;
}

/**
 * Réglage du second facteur dans le profil. Activer est immédiat ;
 * désactiver demande le mot de passe (une session volée ne doit pas pouvoir
 * retirer la protection). Les boutons reflètent l'état enregistré, pas le
 * dernier appui. Erreurs discriminées par `errorCode`. Pour un
 * administrateur, la méthode (mail ou application d'authentification) est
 * affichée en lecture seule : elle se gère depuis le site web.
 */
export function TwoFactorSection({
    enabled,
    mandatory,
    method = 'EMAIL',
    onChanged,
}: TwoFactorSectionProps) {
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [dialogVisible, setDialogVisible] = useState(false);
    const [password, setPassword] = useState('');
    const [dialogError, setDialogError] = useState<string | null>(null);

    function closeDialog() {
        setDialogVisible(false);
        setPassword('');
        setDialogError(null);
    }

    async function enable() {
        setError(null);
        setPending(true);
        try {
            await setTwoFactor(true);
            await onChanged();
        } catch {
            setError("Impossible d'activer la double authentification");
        } finally {
            setPending(false);
        }
    }

    async function confirmDisable() {
        if (!password) return;
        setDialogError(null);
        setPending(true);
        try {
            await setTwoFactor(false, password);
            // Le dialogue ne se ferme qu'une fois l'état rechargé : sinon le
            // réglage afficherait encore « Activée », verrouillé, le temps du
            // rechargement.
            await onChanged();
            closeDialog();
        } catch (err) {
            const { errorCode, userMessage } = err as {
                errorCode?: string;
                userMessage?: string;
            };
            if (errorCode === 'INVALID_PASSWORD') {
                setDialogError(userMessage || 'Mot de passe incorrect');
            } else {
                closeDialog();
                setError(
                    userMessage ||
                        'Impossible de désactiver la double authentification',
                );
            }
        } finally {
            setPending(false);
        }
    }

    function onSelect(value: string) {
        const wanted = value === 'on';
        if (wanted === enabled || pending || mandatory) return;
        if (wanted) void enable();
        else setDialogVisible(true);
    }

    const locked = mandatory || pending;

    return (
        <Card testID="two-factor-section" style={styles.card}>
            <Card.Title title="Double authentification" />
            <Card.Content>
                <Text variant="bodySmall" style={styles.description}>
                    {method === 'TOTP'
                        ? "À chaque connexion depuis un nouvel appareil, le code affiché par votre application d'authentification vous est demandé en plus du mot de passe."
                        : 'À chaque connexion depuis un nouvel appareil, un code à 6 chiffres vous est envoyé par mail en plus du mot de passe.'}{' '}
                    L'appareil reste ensuite reconnu quelques heures.
                </Text>
                <RadioButton.Group
                    onValueChange={onSelect}
                    value={enabled ? 'on' : 'off'}
                >
                    <RadioButton.Item
                        testID="two-factor-enabled-radio"
                        label="Activée"
                        value="on"
                        disabled={locked}
                    />
                    <RadioButton.Item
                        testID="two-factor-disabled-radio"
                        label="Désactivée"
                        value="off"
                        disabled={locked}
                    />
                </RadioButton.Group>
                {mandatory && (
                    <Text
                        testID="two-factor-mandatory-note"
                        variant="bodySmall"
                    >
                        Obligatoire pour les administrateurs.
                    </Text>
                )}
                {mandatory && (
                    <Text
                        testID="two-factor-method"
                        variant="bodySmall"
                        style={styles.method}
                    >
                        {method === 'TOTP'
                            ? "Méthode : application d'authentification."
                            : 'Méthode : code par mail.'}{' '}
                        Se gère depuis le site web.
                    </Text>
                )}
                {error && (
                    <Text
                        testID="two-factor-settings-error"
                        style={styles.error}
                    >
                        {error}
                    </Text>
                )}
            </Card.Content>

            <Portal>
                <Dialog
                    testID="two-factor-disable-dialog"
                    visible={dialogVisible}
                    onDismiss={closeDialog}
                >
                    <Dialog.Title>
                        Désactiver la double authentification
                    </Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={styles.description}>
                            Votre compte ne sera plus protégé que par votre mot
                            de passe. Confirmez avec votre mot de passe.
                        </Text>
                        <TextInput
                            testID="two-factor-password-input"
                            label="Mot de passe"
                            mode="outlined"
                            secureTextEntry
                            autoCapitalize="none"
                            autoCorrect={false}
                            textContentType="oneTimeCode" // Hack iOS : empêche la popup "Enregistrer le mot de passe" qui bloque les tests E2E Detox
                            value={password}
                            onChangeText={setPassword}
                            disabled={pending}
                            error={!!dialogError}
                        />
                        {dialogError && (
                            <Text
                                testID="two-factor-dialog-error"
                                style={styles.error}
                            >
                                {dialogError}
                            </Text>
                        )}
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button
                            testID="two-factor-cancel-button"
                            onPress={closeDialog}
                            disabled={pending}
                        >
                            Annuler
                        </Button>
                        <Button
                            testID="two-factor-confirm-disable-button"
                            onPress={() => void confirmDisable()}
                            disabled={pending || !password}
                            loading={pending}
                        >
                            Désactiver
                        </Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </Card>
    );
}

const styles = StyleSheet.create({
    method: { marginTop: 8 },
    card: { marginBottom: 16 },
    description: { marginBottom: 8 },
    error: { marginTop: 8, color: '#d32f2f' },
});
