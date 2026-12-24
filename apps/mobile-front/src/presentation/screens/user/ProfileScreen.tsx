import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import {
    Text,
    Card,
    Chip,
    Button,
    Divider,
    ActivityIndicator,
    Dialog,
    Portal,
    TextInput,
} from 'react-native-paper';
import { formatBirthdate } from '@od-project/shared';
import { useAuth } from '../../hooks/useAuth';
import { useError } from '../../hooks/useError';
import { loadProfileUseCase } from '../../../application/usecases/user/load-profile.usecase';
import {
    deleteUser,
    updateRgpdConsent,
} from '../../../infrastructure/api/users.api';
import type { UserProfile } from '../../../types/auth';
import { ChangePasswordSection } from './ChangePasswordSection';
import { TwoFactorSection } from './TwoFactorSection';

// Erreurs de suppression affichées dans le dialogue (discriminées par errorCode,
// jamais par le texte du message).
const DELETE_DIALOG_ERROR_CODES = [
    'INVALID_PASSWORD',
    'LAST_ADMIN',
    'LAST_SUPER_ADMIN',
];

export function ProfileScreen() {
    const { user, logout } = useAuth();
    const { handleError } = useError();
    const [profile, setProfile] = useState<UserProfile | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
    const [deletePassword, setDeletePassword] = useState('');
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);

    useEffect(() => {
        loadProfile();
    }, []);

    async function loadProfile() {
        try {
            const userData = await loadProfileUseCase();
            setProfile(userData);
        } catch (error) {
            const err = error as { userMessage?: string };
            handleError(
                err.userMessage || 'Erreur lors du chargement du profil',
            );
        } finally {
            setIsLoading(false);
        }
    }

    function openDeleteDialog() {
        setDeletePassword('');
        setDeleteError(null);
        setDeleteDialogVisible(true);
    }

    function closeDeleteDialog() {
        setDeleteDialogVisible(false);
        setDeletePassword('');
        setDeleteError(null);
    }

    async function handleDeleteAccount() {
        if (!user || !deletePassword) return;
        setDeleteError(null);
        setIsDeleting(true);
        try {
            await deleteUser(user.id, deletePassword);
            await logout();
        } catch (error) {
            const err = error as { userMessage?: string; errorCode?: string };
            if (
                err.errorCode &&
                DELETE_DIALOG_ERROR_CODES.includes(err.errorCode)
            ) {
                setDeleteError(err.userMessage || 'Suppression impossible');
            } else {
                closeDeleteDialog();
                handleError(
                    err.userMessage ||
                        'Erreur lors de la suppression du compte',
                );
            }
        } finally {
            setIsDeleting(false);
        }
    }

    async function handleToggleRgpd() {
        if (!profile?.userInfos) return;
        try {
            await updateRgpdConsent(!profile.userInfos.rgpdConsent);
            await loadProfile();
        } catch (error) {
            const err = error as { userMessage?: string };
            handleError(err.userMessage || 'Erreur lors de la mise à jour');
        }
    }

    if (isLoading) {
        return (
            <View style={styles.loading}>
                <ActivityIndicator size="large" />
            </View>
        );
    }

    return (
        <ScrollView testID="profile-screen" style={styles.container}>
            <Card style={styles.card}>
                <Card.Title title="Informations personnelles" />
                <Card.Content>
                    <View style={styles.row}>
                        <Text variant="labelLarge">Nom :</Text>
                        <Text testID="profile-name">
                            {profile?.firstName ?? user?.firstName}{' '}
                            {profile?.lastName ?? user?.lastName}
                        </Text>
                    </View>
                    <Divider style={styles.divider} />
                    <View style={styles.row}>
                        <Text variant="labelLarge">Email :</Text>
                        <Text testID="profile-email">
                            {profile?.email ?? user?.email}
                        </Text>
                    </View>
                    <Divider style={styles.divider} />
                    <View style={styles.row}>
                        <Text variant="labelLarge">Rôle :</Text>
                        <Chip testID="profile-role">
                            {profile?.role ?? user?.role}
                        </Chip>
                    </View>
                    {profile?.userInfos && (
                        <>
                            <Divider style={styles.divider} />
                            <View style={styles.row}>
                                <Text variant="labelLarge">Sexe :</Text>
                                <Text testID="profile-gender">
                                    {profile.userInfos.gender === 'MALE'
                                        ? 'Homme'
                                        : 'Femme'}
                                </Text>
                            </View>
                            <Divider style={styles.divider} />
                            <View style={styles.row}>
                                <Text variant="labelLarge">
                                    Date de naissance :
                                </Text>
                                <Text testID="profile-birthdate">
                                    {formatBirthdate(
                                        profile.userInfos.birthdate,
                                    )}
                                </Text>
                            </View>
                        </>
                    )}
                </Card.Content>
            </Card>

            {profile?.userInfos && (
                <Card style={styles.card}>
                    <Card.Title title="RGPD" />
                    <Card.Content>
                        <View style={styles.row}>
                            <Text variant="labelLarge">Consentement :</Text>
                            <Chip
                                testID="profile-rgpd"
                                icon={
                                    profile.userInfos.rgpdConsent
                                        ? 'check'
                                        : 'close'
                                }
                                onPress={handleToggleRgpd}
                            >
                                {profile.userInfos.rgpdConsent
                                    ? 'Accepté'
                                    : 'Refusé'}
                            </Chip>
                        </View>
                    </Card.Content>
                </Card>
            )}

            <ChangePasswordSection />

            {profile && (
                <TwoFactorSection
                    enabled={profile.twoFactorEnabled ?? false}
                    mandatory={profile.twoFactorMandatory ?? false}
                    method={profile.twoFactorMethod}
                    onChanged={loadProfile}
                />
            )}

            <Button
                testID="profile-delete-button"
                mode="contained"
                buttonColor="#d32f2f"
                textColor="#fff"
                onPress={openDeleteDialog}
                style={styles.deleteButton}
            >
                Supprimer mon compte
            </Button>

            <Portal>
                <Dialog
                    testID="profile-delete-dialog"
                    visible={deleteDialogVisible}
                    onDismiss={closeDeleteDialog}
                >
                    <Dialog.Title>Supprimer le compte</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={styles.dialogText}>
                            Cette action est irréversible. Confirmez avec votre
                            mot de passe pour supprimer votre compte.
                        </Text>
                        <TextInput
                            testID="profile-delete-password-input"
                            label="Mot de passe"
                            mode="outlined"
                            secureTextEntry
                            autoCapitalize="none"
                            autoCorrect={false}
                            textContentType="oneTimeCode" // Hack iOS : empêche la popup "Enregistrer le mot de passe" qui bloque les tests E2E Detox
                            value={deletePassword}
                            onChangeText={setDeletePassword}
                            disabled={isDeleting}
                            error={!!deleteError}
                        />
                        {deleteError && (
                            <Text
                                testID="profile-delete-error"
                                style={styles.dialogError}
                            >
                                {deleteError}
                            </Text>
                        )}
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button
                            testID="profile-delete-cancel-button"
                            onPress={closeDeleteDialog}
                            disabled={isDeleting}
                        >
                            Annuler
                        </Button>
                        <Button
                            testID="profile-delete-confirm-button"
                            textColor="#d32f2f"
                            onPress={handleDeleteAccount}
                            disabled={isDeleting || !deletePassword}
                            loading={isDeleting}
                        >
                            Supprimer
                        </Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16 },
    loading: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    card: { marginBottom: 16 },
    row: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 8,
    },
    divider: { marginVertical: 4 },
    deleteButton: { marginTop: 16, marginBottom: 32 },
    dialogText: { marginBottom: 12 },
    dialogError: { marginTop: 8, color: '#d32f2f' },
});
