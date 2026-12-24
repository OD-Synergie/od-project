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
import { loginSchema, type LoginFormData } from '../../../schemas/auth.schema';
import { loginUseCase } from '../../../application/usecases/auth/login.usecase';
import { useAuth } from '../../hooks/useAuth';
import { useError } from '../../hooks/useError';
import { useStorage } from '../../hooks/useStorage';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../../infrastructure/navigation/navigation';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export function LoginScreen({ navigation, route }: Props) {
    const { refresh } = useAuth();
    const { handleError } = useError();
    const storage = useStorage();
    const [isLoading, setIsLoading] = useState(false);
    // Admin sans application d'authentification : refusé ici, l'activation se
    // fait sur le site web (`TOTP_ENROLLMENT_REQUIRED`).
    const [enrollmentMessage, setEnrollmentMessage] = useState<string | null>(
        null,
    );
    const infoMessage = route.params?.message;

    const {
        control,
        handleSubmit,
        formState: { errors },
    } = useForm<LoginFormData>({
        resolver: zodResolver(loginSchema),
        defaultValues: { email: '', password: '' },
    });

    async function onSubmit(data: LoginFormData) {
        setEnrollmentMessage(null);
        setIsLoading(true);
        try {
            const outcome = await loginUseCase({
                data,
                storage,
                onSuccess: refresh,
            });
            if (outcome.twoFactorRequired) {
                navigation.navigate('LoginTwoFactor', {
                    challengeToken: outcome.challengeToken,
                    method: outcome.method,
                    email: data.email,
                    codeDelivery: outcome.codeDelivery,
                });
            }
        } catch (error) {
            const err = error as { userMessage?: string; errorCode?: string };
            if (err.errorCode === 'LOGIN_RECOVERY_REQUIRED') {
                navigation.navigate('LoginRecoveryCode', { email: data.email });
            } else if (err.errorCode === 'TOTP_ENROLLMENT_REQUIRED') {
                setEnrollmentMessage(
                    err.userMessage ||
                        "Activez d'abord votre application d'authentification sur le site web, puis reconnectez-vous.",
                );
            } else if (err.errorCode === 'EMAIL_NOT_VERIFIED') {
                // Compte non vérifié (code expiré, onglet fermé…) : écran de saisie
                // du code, où l'on peut aussi en redemander un nouveau.
                navigation.navigate('VerifyEmailCode', { email: data.email });
            } else {
                handleError(err.userMessage || 'Identifiants invalides');
            }
        } finally {
            setIsLoading(false);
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
                    Connexion
                </Text>

                {infoMessage ? (
                    <View testID="login-info-message" style={styles.infoBox}>
                        <Text style={styles.infoText}>{infoMessage}</Text>
                    </View>
                ) : null}

                {enrollmentMessage ? (
                    <View
                        testID="login-totp-enrollment-message"
                        style={styles.infoBox}
                    >
                        <Text style={styles.infoText}>{enrollmentMessage}</Text>
                    </View>
                ) : null}

                <Controller
                    control={control}
                    name="email"
                    render={({ field: { onChange, onBlur, value } }) => (
                        <View>
                            <TextInput
                                testID="login-email-input"
                                label="Email"
                                value={value}
                                onChangeText={onChange}
                                onBlur={onBlur}
                                keyboardType="email-address"
                                autoCapitalize="none"
                                autoComplete="off"
                                textContentType="oneTimeCode" // Hack iOS : empêche la popup "Enregistrer le mot de passe" qui bloque les tests E2E Detox
                                error={!!errors.email}
                                style={styles.input}
                            />
                            {errors.email && (
                                <HelperText type="error">
                                    {errors.email.message}
                                </HelperText>
                            )}
                        </View>
                    )}
                />

                <Controller
                    control={control}
                    name="password"
                    render={({ field: { onChange, onBlur, value } }) => (
                        <View>
                            <TextInput
                                testID="login-password-input"
                                label="Mot de passe"
                                value={value}
                                onChangeText={onChange}
                                onBlur={onBlur}
                                secureTextEntry
                                autoComplete="off"
                                textContentType="oneTimeCode" // Hack iOS : empêche la popup "Enregistrer le mot de passe" qui bloque les tests E2E Detox
                                error={!!errors.password}
                                style={styles.input}
                            />
                            {errors.password && (
                                <HelperText type="error">
                                    {errors.password.message}
                                </HelperText>
                            )}
                        </View>
                    )}
                />

                <Button
                    testID="login-submit-button"
                    mode="contained"
                    onPress={() => void handleSubmit(onSubmit)()}
                    loading={isLoading}
                    disabled={isLoading}
                    style={styles.button}
                >
                    Se connecter
                </Button>

                <Button
                    testID="login-forgot-password-link"
                    mode="text"
                    onPress={() => navigation.navigate('ForgotPassword')}
                    style={styles.link}
                >
                    Mot de passe oublié ?
                </Button>

                <Button
                    testID="login-signup-link"
                    mode="text"
                    onPress={() => navigation.navigate('Signup')}
                    style={styles.link}
                >
                    Pas encore de compte ? S'inscrire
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
});
