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
import { verifyTwoFactorUseCase } from '../../../application/usecases/auth/verify-two-factor.usecase';
import { resendTwoFactor } from '../../../infrastructure/api/auth.api';
import { useAuth } from '../../hooks/useAuth';
import { useStorage } from '../../hooks/useStorage';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../../infrastructure/navigation/navigation';
import type { CodeDelivery } from '../../../types/auth';

type Props = NativeStackScreenProps<AuthStackParamList, 'LoginTwoFactor'>;

/** 6 chiffres (code par mail ou de l'application d'authentification). */
const codeSchema = z.object({
    otp: z.string().regex(/^\d{6}$/, 'Code invalide'),
});
type CodeFormData = z.infer<typeof codeSchema>;

const EMAIL_INFO: Record<CodeDelivery, string> = {
    sent: 'Un code de connexion vient de vous être envoyé par mail. Il est valable 5 minutes.',
    'already-sent':
        'Un code vous a déjà été envoyé par mail il y a moins de 5 minutes : saisissez-le, ou demandez-en un nouveau.',
    'quota-reached':
        "Trop de codes ont été envoyés aujourd'hui pour ce compte : aucun nouveau code n'est parti. Réessayez plus tard, ou réinitialisez votre mot de passe.",
};

const TOTP_INFO =
    "Saisissez le code à 6 chiffres affiché par votre application d'authentification. Téléphone perdu : demandez à un super administrateur de réinitialiser votre application.";

/**
 * Seconde étape de la connexion : code reçu par mail, ou code de
 * l'application d'authentification pour un administrateur en TOTP. Le jeton de défi ne vit que dans les paramètres de navigation (en
 * mémoire) ; une fois le code accepté, la session s'ouvre et l'appareil
 * devient de confiance (jeton gardé dans le trousseau). Trop d'échecs du TOTP
 * : le compte passe en récupération de connexion, l'écran de code de
 * récupération prend le relais.
 */
export function LoginTwoFactorScreen({ navigation, route }: Props) {
    const {
        challengeToken,
        method,
        email,
        codeDelivery = 'sent',
    } = route.params;
    const quotaReached = method === 'EMAIL' && codeDelivery === 'quota-reached';
    const { refresh } = useAuth();
    const storage = useStorage();
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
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
        setError('');
        setIsLoading(true);
        try {
            await verifyTwoFactorUseCase({
                challengeToken,
                otp: data.otp,
                storage,
                onSuccess: refresh,
            });
        } catch (err) {
            const { userMessage, errorCode } = err as {
                userMessage?: string;
                errorCode?: string;
            };
            if (errorCode === 'LOGIN_RECOVERY_REQUIRED') {
                navigation.navigate('LoginRecoveryCode', { email });
                return;
            }
            setError(userMessage || 'Code invalide ou expiré.');
        } finally {
            setIsLoading(false);
        }
    }

    async function handleResend() {
        setResendStatus('sending');
        try {
            await resendTwoFactor(challengeToken);
        } catch {
            // Ignoré : même confirmation qu'un code parte ou non.
        } finally {
            // Réponse identique qu'un code parte ou non (délai, plafond).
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

                <View testID="two-factor-info" style={styles.infoBox}>
                    <Text style={styles.infoText}>
                        {method === 'TOTP'
                            ? TOTP_INFO
                            : EMAIL_INFO[codeDelivery]}
                    </Text>
                </View>

                {error ? (
                    <HelperText testID="two-factor-error" type="error" visible>
                        {error}
                    </HelperText>
                ) : null}

                <Controller
                    control={control}
                    name="otp"
                    render={({ field: { onChange, onBlur, value } }) => (
                        <View>
                            <TextInput
                                testID="two-factor-code-input"
                                label="Code"
                                value={value}
                                onChangeText={(text) => onChange(text.trim())}
                                onBlur={onBlur}
                                keyboardType="numeric"
                                autoCapitalize="none"
                                maxLength={6}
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
                    testID="two-factor-submit-button"
                    mode="contained"
                    onPress={() => void handleSubmit(onSubmit)()}
                    loading={isLoading}
                    disabled={isLoading}
                    style={styles.button}
                >
                    Valider le code
                </Button>

                {method === 'TOTP' || quotaReached ? null : resendStatus ===
                  'sent' ? (
                    <Text
                        testID="two-factor-resend-confirmation"
                        style={styles.resendConfirmation}
                    >
                        Si un nouvel envoi était possible, un code vient de
                        partir.
                    </Text>
                ) : (
                    <Button
                        testID="two-factor-resend-button"
                        mode="outlined"
                        onPress={handleResend}
                        loading={resendStatus === 'sending'}
                        disabled={resendStatus === 'sending'}
                        style={styles.button}
                    >
                        Renvoyer un code
                    </Button>
                )}

                <Button
                    testID="two-factor-restart-button"
                    mode="text"
                    onPress={() => navigation.navigate('Login')}
                    style={styles.button}
                >
                    Revenir à la connexion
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
