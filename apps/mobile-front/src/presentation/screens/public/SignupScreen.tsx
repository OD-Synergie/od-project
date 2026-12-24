import React, { useState } from 'react';
import {
    View,
    StyleSheet,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    SafeAreaView,
} from 'react-native';
import {
    TextInput,
    Button,
    Text,
    HelperText,
    SegmentedButtons,
} from 'react-native-paper';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
    signupSchema,
    type SignupFormData,
} from '../../../schemas/auth.schema';
import { signupUseCase } from '../../../application/usecases/auth/signup.usecase';
import { useError } from '../../hooks/useError';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../../infrastructure/navigation/navigation';

type Props = NativeStackScreenProps<AuthStackParamList, 'Signup'>;

export function SignupScreen({ navigation }: Props) {
    const { handleError } = useError();
    const [isLoading, setIsLoading] = useState(false);

    const {
        control,
        handleSubmit,
        formState: { errors },
    } = useForm<SignupFormData>({
        resolver: zodResolver(signupSchema),
        defaultValues: {
            firstName: '',
            lastName: '',
            email: '',
            password: '',
            gender: undefined,
            birthdate: '',
        },
    });

    async function onSubmit(data: SignupFormData) {
        setIsLoading(true);
        try {
            await signupUseCase({ data });
            // Le back impose la vérification d'email avant login (cf. signup.usecase.ts).
            // Pas de site web public : un code à 6 chiffres est envoyé par mail et se
            // saisit dans l'app — on ouvre directement l'écran de saisie du code.
            navigation.navigate('VerifyEmailCode', { email: data.email });
        } catch (error) {
            const err = error as { userMessage?: string };
            handleError(err.userMessage || "Erreur lors de l'inscription");
        } finally {
            setIsLoading(false);
        }
    }

    return (
        <SafeAreaView style={styles.container}>
            <KeyboardAvoidingView
                style={styles.container}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            >
                <ScrollView
                    testID="signup-scroll"
                    contentContainerStyle={styles.content}
                    keyboardShouldPersistTaps="handled"
                >
                    <Text variant="headlineMedium" style={styles.title}>
                        Inscription
                    </Text>

                    <Controller
                        control={control}
                        name="firstName"
                        render={({ field: { onChange, onBlur, value } }) => (
                            <View>
                                <TextInput
                                    testID="signup-firstname-input"
                                    label="Prénom"
                                    value={value}
                                    onChangeText={onChange}
                                    onBlur={onBlur}
                                    error={!!errors.firstName}
                                    style={styles.input}
                                />
                                {errors.firstName && (
                                    <HelperText type="error">
                                        {errors.firstName.message}
                                    </HelperText>
                                )}
                            </View>
                        )}
                    />

                    <Controller
                        control={control}
                        name="lastName"
                        render={({ field: { onChange, onBlur, value } }) => (
                            <View>
                                <TextInput
                                    testID="signup-lastname-input"
                                    label="Nom"
                                    value={value}
                                    onChangeText={onChange}
                                    onBlur={onBlur}
                                    error={!!errors.lastName}
                                    style={styles.input}
                                />
                                {errors.lastName && (
                                    <HelperText type="error">
                                        {errors.lastName.message}
                                    </HelperText>
                                )}
                            </View>
                        )}
                    />

                    <Controller
                        control={control}
                        name="gender"
                        render={({ field: { onChange, value } }) => (
                            <View style={styles.genderContainer}>
                                <Text
                                    variant="labelLarge"
                                    style={styles.genderLabel}
                                >
                                    Sexe
                                </Text>
                                <SegmentedButtons
                                    value={value || ''}
                                    onValueChange={onChange}
                                    buttons={[
                                        {
                                            value: 'MALE',
                                            label: 'Homme',
                                            testID: 'signup-gender-male',
                                        },
                                        {
                                            value: 'FEMALE',
                                            label: 'Femme',
                                            testID: 'signup-gender-female',
                                        },
                                    ]}
                                />
                                {errors.gender && (
                                    <HelperText type="error">
                                        {errors.gender.message}
                                    </HelperText>
                                )}
                            </View>
                        )}
                    />

                    <Controller
                        control={control}
                        name="birthdate"
                        render={({ field: { onChange, onBlur, value } }) => (
                            <View testID="signup-birthdate-wrapper">
                                <TextInput
                                    mode="outlined"
                                    testID="signup-birthdate-input"
                                    label="Date de naissance (AAAA-MM-JJ)"
                                    value={value}
                                    onChangeText={onChange}
                                    onBlur={onBlur}
                                    placeholder="1990-05-14"
                                    keyboardType="numbers-and-punctuation"
                                    maxLength={10}
                                    error={!!errors.birthdate}
                                    style={styles.input}
                                />
                                {errors.birthdate && (
                                    <HelperText type="error">
                                        {errors.birthdate.message}
                                    </HelperText>
                                )}
                            </View>
                        )}
                    />

                    <Controller
                        control={control}
                        name="email"
                        render={({ field: { onChange, onBlur, value } }) => (
                            <View>
                                <TextInput
                                    testID="signup-email-input"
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
                                    testID="signup-password-input"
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
                        testID="signup-submit-button"
                        mode="contained"
                        onPress={() => void handleSubmit(onSubmit)()}
                        loading={isLoading}
                        disabled={isLoading}
                        style={styles.button}
                    >
                        S'inscrire
                    </Button>

                    <Button
                        testID="signup-login-link"
                        mode="text"
                        onPress={() => navigation.navigate('Login')}
                        style={styles.link}
                    >
                        Déjà un compte ? Se connecter
                    </Button>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    content: { flexGrow: 1, paddingTop: 40, padding: 24 },
    title: { textAlign: 'center', marginBottom: 32 },
    input: { marginBottom: 8 },
    genderContainer: { marginBottom: 8 },
    genderLabel: { marginBottom: 8 },
    button: { marginTop: 16 },
    link: { marginTop: 8 },
});
