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
import {
    verifyEmailCode,
    resendVerification,
} from '../../../infrastructure/api/auth.api';
import { useError } from '../../hooks/useError';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../../infrastructure/navigation/navigation';

type Props = NativeStackScreenProps<AuthStackParamList, 'VerifyEmailCode'>;

// L'email arrive fixe depuis les route params (saisi à l'inscription ou à la
// connexion) : seul le code est éditable ici.
const codeSchema = z.object({
    code: z.string().regex(/^\d{6}$/, 'Code invalide (6 chiffres)'),
});
type CodeFormData = z.infer<typeof codeSchema>;

/**
 * Vérification de l'email par code à 6 chiffres. Pas de site web public : le mail
 * contient un code, saisi ici. Le lien « Renvoyer un nouveau code » permet d'en
 * obtenir un autre (l'ancien est alors invalidé côté back).
 */
export function VerifyEmailCodeScreen({ navigation, route }: Props) {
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
    } = useForm<CodeFormData>({
        resolver: zodResolver(codeSchema),
        defaultValues: { code: '' },
    });

    async function onSubmit(data: CodeFormData) {
        setIsLoading(true);
        try {
            await verifyEmailCode(email, data.code);
            navigation.navigate('Login', {
                message:
                    'Email vérifié. Vous pouvez maintenant vous connecter.',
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
            await resendVerification(email);
            // Le back est anti-énumération : réponse identique que le compte soit
            // en attente, déjà vérifié ou inconnu — la confirmation reste donc
            // volontairement conditionnelle (« si votre compte… »).
            setResendStatus('sent');
        } catch (error) {
            // Échec réseau / serveur : on ne prétend pas qu'un code est parti.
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
                    Vérifiez votre email
                </Text>

                <View testID="verify-email-info" style={styles.infoBox}>
                    <Text style={styles.infoText}>
                        Un code à 6 chiffres a été envoyé à {email}.
                        Saisissez-le pour activer votre compte. Il est valide 5
                        minutes.
                    </Text>
                </View>

                <Controller
                    control={control}
                    name="code"
                    render={({ field: { onChange, onBlur, value } }) => (
                        <View>
                            <TextInput
                                mode="outlined"
                                testID="verify-email-code-input"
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

                <Button
                    testID="verify-email-code-submit-button"
                    mode="contained"
                    onPress={() => void handleSubmit(onSubmit)()}
                    loading={isLoading}
                    disabled={isLoading}
                    style={styles.button}
                >
                    Valider mon email
                </Button>

                <Button
                    testID="resend-verification-code-button"
                    mode="text"
                    onPress={handleResend}
                    loading={resendStatus === 'sending'}
                    disabled={resendStatus === 'sending'}
                    style={styles.link}
                >
                    Vous n&apos;avez pas reçu le code ? Renvoyer un nouveau code
                </Button>
                {resendStatus === 'sent' && (
                    <Text
                        testID="resend-verification-code-confirmation"
                        style={styles.resendConfirmation}
                    >
                        Si votre compte est en attente de vérification, un
                        nouveau code a été envoyé (une demande par minute).
                    </Text>
                )}

                <Button
                    testID="verify-email-back-to-login-button"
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
