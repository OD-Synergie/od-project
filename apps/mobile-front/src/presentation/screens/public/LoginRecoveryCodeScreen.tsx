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
import { z } from 'zod';
import { loginWithCodeUseCase } from '../../../application/usecases/auth/login-with-code.usecase';
import { resendLoginCode } from '../../../infrastructure/api/auth.api';
import { useAuth } from '../../hooks/useAuth';
import { useError } from '../../hooks/useError';
import { useStorage } from '../../hooks/useStorage';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../../infrastructure/navigation/navigation';

type Props = NativeStackScreenProps<AuthStackParamList, 'LoginRecoveryCode'>;

// L'email arrive fixe depuis les route params (saisi sur l'écran Login) — seul
// le code est éditable ici, pas besoin du schéma email+code complet du package
// partagé pour valider un formulaire à un seul champ.
const codeSchema = z.object({
    otp: z.string().regex(/^\d{6}$/, 'Code invalide'),
});
type CodeFormData = z.infer<typeof codeSchema>;

export function LoginRecoveryCodeScreen({ navigation, route }: Props) {
    const { email } = route.params;
    const { refresh } = useAuth();
    const { handleError } = useError();
    const storage = useStorage();
    const [isLoading, setIsLoading] = useState(false);
    const [resendStatus, setResendStatus] = useState<
        'idle' | 'sending' | 'sent'
    >('idle');

    const {
        control,
        handleSubmit,
        formState: { errors },
    } = useForm<CodeFormData>({
        resolver: zodResolver(codeSchema),
        defaultValues: { otp: '' },
    });

    async function onSubmit(data: CodeFormData) {
        setIsLoading(true);
        try {
            const outcome = await loginWithCodeUseCase({
                email,
                otp: data.otp,
                storage,
                onSuccess: refresh,
            });
            if (outcome.passwordLoginRequired) {
                // Compte protégé par le second facteur : le code a seulement
                // débloqué le compte, reconnexion par mot de passe puis code.
                navigation.navigate('Login', {
                    message:
                        'Votre compte est débloqué. Reconnectez-vous avec votre mot de passe.',
                });
            }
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
            await resendLoginCode(email);
        } finally {
            // Toujours afficher 'sent' : le back est anti-énumération (réponse
            // identique que le compte soit en recovery ou non), donc on ne sait
            // pas distinguer un succès d'un no-op silencieux.
            setResendStatus('sent');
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
                    Code de connexion
                </Text>

                <View
                    testID="login-recovery-required-alert"
                    style={styles.infoBox}
                >
                    <Text style={styles.infoText}>
                        Compte temporairement bloqué suite à plusieurs échecs de
                        connexion. Un code vous a été envoyé par email pour vous
                        reconnecter. Si le mail contient plutôt un lien (trop de
                        codes demandés aujourd&apos;hui), ouvrez-le pour choisir
                        un nouveau mot de passe : cela débloque aussi le compte.
                    </Text>
                </View>

                <Controller
                    control={control}
                    name="otp"
                    render={({ field: { onChange, onBlur, value } }) => (
                        <View>
                            <TextInput
                                testID="login-recovery-code-input"
                                label="Code"
                                value={value}
                                onChangeText={onChange}
                                onBlur={onBlur}
                                keyboardType="numeric"
                                autoComplete="off"
                                textContentType="oneTimeCode"
                                error={!!errors.otp}
                                style={styles.input}
                            />
                            {errors.otp && (
                                <HelperText type="error">
                                    {errors.otp.message}
                                </HelperText>
                            )}
                        </View>
                    )}
                />

                <Button
                    testID="login-recovery-code-submit-button"
                    mode="contained"
                    onPress={() => void handleSubmit(onSubmit)()}
                    loading={isLoading}
                    disabled={isLoading}
                    style={styles.button}
                >
                    Se connecter avec le code
                </Button>

                {resendStatus === 'sent' ? (
                    <Text
                        testID="resend-login-code-confirmation"
                        style={styles.resendConfirmation}
                    >
                        Si votre compte est en attente, un nouveau code a été
                        envoyé.
                    </Text>
                ) : (
                    <Button
                        testID="resend-login-code-button"
                        mode="outlined"
                        onPress={handleResend}
                        loading={resendStatus === 'sending'}
                        disabled={resendStatus === 'sending'}
                        style={styles.button}
                    >
                        Renvoyer le code
                    </Button>
                )}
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
        marginTop: 16,
        textAlign: 'center',
        color: '#666',
    },
});
