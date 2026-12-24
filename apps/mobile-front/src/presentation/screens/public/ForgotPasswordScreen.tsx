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
import {
    forgotPasswordSchema,
    type ForgotPasswordFormData,
} from '../../../schemas/auth.schema';
import { forgotPassword } from '../../../infrastructure/api/auth.api';
import { useError } from '../../hooks/useError';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../../infrastructure/navigation/navigation';

type Props = NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>;

/**
 * Demande d'un code de réinitialisation, saisi ensuite dans l'application.
 *
 * Anti-énumération : le back répond de la même façon que le compte existe ou
 * non, l'écran enchaîne donc toujours sur la saisie du code.
 */
export function ForgotPasswordScreen({ navigation }: Props) {
    const { handleError } = useError();
    const [isLoading, setIsLoading] = useState(false);

    const {
        control,
        handleSubmit,
        formState: { errors },
    } = useForm<ForgotPasswordFormData>({
        resolver: zodResolver(forgotPasswordSchema),
        defaultValues: { email: '' },
    });

    async function onSubmit(data: ForgotPasswordFormData) {
        setIsLoading(true);
        try {
            await forgotPassword(data.email);
            navigation.navigate('ResetPassword', { email: data.email });
        } catch (error) {
            const err = error as { userMessage?: string };
            handleError(
                err.userMessage ||
                    "Impossible d'envoyer le code. Vérifiez votre connexion et réessayez.",
            );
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
                    Mot de passe oublié
                </Text>

                <Controller
                    control={control}
                    name="email"
                    render={({ field: { onChange, onBlur, value } }) => (
                        <View>
                            <TextInput
                                testID="forgot-password-email-input"
                                label="Email"
                                value={value}
                                onChangeText={onChange}
                                onBlur={onBlur}
                                keyboardType="email-address"
                                autoCapitalize="none"
                                autoComplete="off"
                                textContentType="oneTimeCode"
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

                <Button
                    testID="forgot-password-submit-button"
                    mode="contained"
                    onPress={() => void handleSubmit(onSubmit)()}
                    loading={isLoading}
                    disabled={isLoading}
                    style={styles.button}
                >
                    Envoyer le code
                </Button>

                <Button
                    testID="forgot-password-back-to-login-button"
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
});
