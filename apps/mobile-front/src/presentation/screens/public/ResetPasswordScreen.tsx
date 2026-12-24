import React, { useState } from 'react';
import {
    View,
    StyleSheet,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
} from 'react-native';
import { TextInput, Button, Text, HelperText } from 'react-native-paper';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { resetPasswordWithCodeSchema } from '../../../schemas/auth.schema';
import {
    resetPassword,
    forgotPassword,
} from '../../../infrastructure/api/auth.api';
import { useError } from '../../hooks/useError';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../../infrastructure/navigation/navigation';

type Props = NativeStackScreenProps<AuthStackParamList, 'ResetPassword'>;

// L'email arrive des route params : seuls le code et le mot de passe sont saisis.
const formSchema = resetPasswordWithCodeSchema.omit({ email: true });
type FormData = { code: string; newPassword: string };

/** Saisie du code reçu par mail et du nouveau mot de passe. */
export function ResetPasswordScreen({ navigation, route }: Props) {
    const { email } = route.params;
    const { handleError } = useError();
    const [isLoading, setIsLoading] = useState(false);
    const [resendStatus, setResendStatus] = useState<
        'idle' | 'sending' | 'sent'
    >('idle');

    const {
        control,
        handleSubmit,
        formState: { errors },
    } = useForm<FormData>({
        resolver: zodResolver(formSchema),
        defaultValues: { code: '', newPassword: '' },
    });

    async function onSubmit(data: FormData) {
        setIsLoading(true);
        try {
            await resetPassword(email, data.code, data.newPassword);
            navigation.navigate('Login', {
                message:
                    'Mot de passe modifié. Vous pouvez maintenant vous connecter.',
            });
        } catch (error) {
            const err = error as { userMessage?: string };
            handleError(err.userMessage || 'Code invalide ou expiré.');
        } finally {
            setIsLoading(false);
        }
    }

    async function handleResend() {
        setResendStatus('sending');
        try {
            await forgotPassword(email);
            setResendStatus('sent');
        } catch (error) {
            const err = error as { userMessage?: string };
            handleError(
                err.userMessage ||
                    "Impossible d'envoyer le code. Vérifiez votre connexion et réessayez.",
            );
            setResendStatus('idle');
        }
    }

    return (
        <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            <ScrollView
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
            >
                <Text variant="headlineMedium" style={styles.title}>
                    Nouveau mot de passe
                </Text>

                <View testID="reset-password-info" style={styles.infoBox}>
                    <Text style={styles.infoText}>
                        Si {email} correspond à un compte, un code à 6 chiffres
                        vient de lui être envoyé. Il est valide 5 minutes. Si le
                        mail contient plutôt un lien (trop de codes demandés
                        aujourd&apos;hui), ouvrez-le pour choisir votre mot de
                        passe sur le site.
                    </Text>
                </View>

                <Controller
                    control={control}
                    name="code"
                    render={({ field: { onChange, onBlur, value } }) => (
                        <View>
                            <TextInput
                                testID="reset-password-code-input"
                                label="Code"
                                value={value}
                                onChangeText={onChange}
                                onBlur={onBlur}
                                keyboardType="numeric"
                                maxLength={6}
                                autoComplete="off"
                                textContentType="oneTimeCode"
                                error={!!errors.code}
                                style={styles.input}
                            />
                            {errors.code && (
                                <HelperText type="error">
                                    {errors.code.message}
                                </HelperText>
                            )}
                        </View>
                    )}
                />

                <Controller
                    control={control}
                    name="newPassword"
                    render={({ field: { onChange, onBlur, value } }) => (
                        <View>
                            <TextInput
                                testID="reset-password-new-password-input"
                                label="Nouveau mot de passe"
                                value={value}
                                onChangeText={onChange}
                                onBlur={onBlur}
                                secureTextEntry
                                autoCapitalize="none"
                                autoComplete="off"
                                textContentType="oneTimeCode" // évite la popup iOS d'enregistrement du mot de passe (E2E Detox)
                                error={!!errors.newPassword}
                                style={styles.input}
                            />
                            {errors.newPassword && (
                                <HelperText type="error">
                                    {errors.newPassword.message}
                                </HelperText>
                            )}
                        </View>
                    )}
                />

                <Button
                    testID="reset-password-submit-button"
                    mode="contained"
                    onPress={() => void handleSubmit(onSubmit)()}
                    loading={isLoading}
                    disabled={isLoading}
                    style={styles.button}
                >
                    Changer mon mot de passe
                </Button>

                <Button
                    testID="reset-password-resend-button"
                    mode="text"
                    onPress={handleResend}
                    loading={resendStatus === 'sending'}
                    disabled={resendStatus === 'sending'}
                    style={styles.link}
                >
                    Renvoyer un nouveau code
                </Button>
                {resendStatus === 'sent' && (
                    <Text
                        testID="reset-password-resend-confirmation"
                        style={styles.resendConfirmation}
                    >
                        Si le compte existe, un nouveau code a été envoyé (une
                        demande par minute, cinq par jour).
                    </Text>
                )}

                <Button
                    testID="reset-password-back-to-login-button"
                    mode="text"
                    onPress={() => navigation.navigate('Login')}
                    style={styles.link}
                >
                    Retour à la connexion
                </Button>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    content: { flexGrow: 1, justifyContent: 'center', padding: 24 },
    title: { textAlign: 'center', marginBottom: 32 },
    input: { marginBottom: 8 },
    button: { marginTop: 16 },
    link: { marginTop: 8 },
    infoBox: {
        backgroundColor: '#E3F2FD',
        borderLeftWidth: 4,
        borderLeftColor: '#1976D2',
        padding: 12,
        marginBottom: 16,
        borderRadius: 4,
    },
    infoText: { color: '#0D47A1' },
    resendConfirmation: {
        marginTop: 8,
        textAlign: 'center',
        color: '#666',
    },
});
