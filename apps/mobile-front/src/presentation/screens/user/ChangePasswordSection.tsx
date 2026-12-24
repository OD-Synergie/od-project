import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Button, Card, Text, TextInput } from 'react-native-paper';
import { changePasswordUseCase } from '../../../application/usecases/auth/change-password.usecase';
import { changePasswordSchema } from '../../../schemas/auth.schema';
import { useStorage } from '../../hooks/useStorage';

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' };

type Field = keyof typeof EMPTY;

const FIELDS: { name: Field; label: string }[] = [
    { name: 'currentPassword', label: 'Mot de passe actuel' },
    { name: 'newPassword', label: 'Nouveau mot de passe' },
    { name: 'confirmPassword', label: 'Confirmer le nouveau mot de passe' },
];

/** Première erreur de saisie, `null` si tout est valide. */
function validate({
    confirmPassword,
    ...passwords
}: typeof EMPTY): string | null {
    const issue = changePasswordSchema.safeParse(passwords).error?.issues[0];
    if (issue) return issue.message;
    return passwords.newPassword === confirmPassword
        ? null
        : 'Les mots de passe ne correspondent pas';
}

/**
 * Changement de mot de passe dans le profil. L'actuel est exigé : une session
 * volée ne suffit pas. Les autres appareils sont déconnectés.
 */
export function ChangePasswordSection() {
    const storage = useStorage();
    const [values, setValues] = useState(EMPTY);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const [pending, setPending] = useState(false);

    async function submit() {
        const invalid = validate(values);
        setError(invalid);
        setSuccess(false);
        if (invalid) return;

        setPending(true);
        try {
            const { currentPassword, newPassword } = values;
            await changePasswordUseCase({
                currentPassword,
                newPassword,
                storage,
            });
            setValues(EMPTY);
            setSuccess(true);
        } catch (err) {
            const { userMessage } = err as { userMessage?: string };
            setError(userMessage || 'Impossible de changer le mot de passe');
        } finally {
            setPending(false);
        }
    }

    return (
        <Card testID="change-password-section" style={styles.card}>
            <Card.Title title="Mot de passe" />
            <Card.Content>
                <Text variant="bodySmall">
                    Changer de mot de passe déconnecte vos autres appareils.
                </Text>
                {FIELDS.map(({ name, label }) => (
                    <TextInput
                        key={name}
                        testID={`change-password-${name}-input`}
                        label={label}
                        mode="outlined"
                        secureTextEntry
                        autoCapitalize="none"
                        autoCorrect={false}
                        textContentType="oneTimeCode" // Hack iOS : empêche la popup "Enregistrer le mot de passe" qui bloque les tests E2E Detox
                        value={values[name]}
                        onChangeText={(value) =>
                            setValues((v) => ({ ...v, [name]: value }))
                        }
                        disabled={pending}
                        style={styles.input}
                    />
                ))}
                {error && (
                    <Text testID="change-password-error" style={styles.error}>
                        {error}
                    </Text>
                )}
                {success && (
                    <Text
                        testID="change-password-success"
                        style={styles.message}
                    >
                        Mot de passe modifié.
                    </Text>
                )}
                <Button
                    testID="change-password-submit"
                    mode="contained"
                    onPress={() => void submit()}
                    disabled={pending}
                    loading={pending}
                    style={styles.message}
                >
                    Changer le mot de passe
                </Button>
            </Card.Content>
        </Card>
    );
}

const styles = StyleSheet.create({
    card: { marginBottom: 16 },
    input: { marginTop: 8 },
    message: { marginTop: 8 },
    error: { marginTop: 8, color: '#d32f2f' },
});
