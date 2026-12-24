import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ActivityIndicator, View } from 'react-native';
import { SessionUnavailableScreen } from '../../presentation/screens/public/SessionUnavailableScreen';
import { useAuth } from '../../presentation/hooks/useAuth';
import { LoginScreen } from '../../presentation/screens/public/LoginScreen';
import { ForgotPasswordScreen } from '../../presentation/screens/public/ForgotPasswordScreen';
import { ResetPasswordScreen } from '../../presentation/screens/public/ResetPasswordScreen';
import { SignupScreen } from '../../presentation/screens/public/SignupScreen';
import { LoginRecoveryCodeScreen } from '../../presentation/screens/public/LoginRecoveryCodeScreen';
import { LoginTwoFactorScreen } from '../../presentation/screens/public/LoginTwoFactorScreen';
import { VerifyEmailCodeScreen } from '../../presentation/screens/public/VerifyEmailCodeScreen';
import { HomeScreen } from '../../presentation/screens/user/HomeScreen';
import { ProfileScreen } from '../../presentation/screens/user/ProfileScreen';
import type { CodeDelivery, TwoFactorMethod } from '../../types/auth';

export type AuthStackParamList = {
    Login: { message?: string } | undefined;
    Signup: undefined;
    ForgotPassword: undefined;
    ResetPassword: { email: string };
    LoginRecoveryCode: { email: string };
    /**
     * Second facteur : jeton de défi (en mémoire seulement), méthode, et email
     * pour ouvrir la récupération de connexion après trop d'échecs du TOTP.
     */
    LoginTwoFactor: {
        challengeToken: string;
        method: TwoFactorMethod;
        email: string;
        /** Méthode EMAIL : ce qui s'est passé au login (défaut : envoyé). */
        codeDelivery?: CodeDelivery;
    };
    VerifyEmailCode: { email: string };
};

export type AppStackParamList = {
    Home: undefined;
    Profile: undefined;
};

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const AppStack = createNativeStackNavigator<AppStackParamList>();

function AuthNavigator() {
    return (
        <AuthStack.Navigator screenOptions={{ headerShown: false }}>
            <AuthStack.Screen name="Login" component={LoginScreen} />
            <AuthStack.Screen name="Signup" component={SignupScreen} />
            <AuthStack.Screen
                name="ForgotPassword"
                component={ForgotPasswordScreen}
            />
            <AuthStack.Screen
                name="ResetPassword"
                component={ResetPasswordScreen}
            />
            <AuthStack.Screen
                name="LoginRecoveryCode"
                component={LoginRecoveryCodeScreen}
            />
            <AuthStack.Screen
                name="LoginTwoFactor"
                component={LoginTwoFactorScreen}
            />
            <AuthStack.Screen
                name="VerifyEmailCode"
                component={VerifyEmailCodeScreen}
            />
        </AuthStack.Navigator>
    );
}

function AppNavigator() {
    return (
        <AppStack.Navigator>
            <AppStack.Screen
                name="Home"
                component={HomeScreen}
                options={{ title: 'Accueil' }}
            />
            <AppStack.Screen
                name="Profile"
                component={ProfileScreen}
                options={{ title: 'Mon profil' }}
            />
        </AppStack.Navigator>
    );
}

export function RootNavigator() {
    const { isAuthenticated, loading, unavailable, refresh } = useAuth();

    if (loading) {
        return (
            <View
                style={{
                    flex: 1,
                    justifyContent: 'center',
                    alignItems: 'center',
                }}
            >
                <ActivityIndicator size="large" />
            </View>
        );
    }

    if (unavailable) {
        return <SessionUnavailableScreen onRetry={() => void refresh()} />;
    }

    return (
        <NavigationContainer>
            {isAuthenticated ? <AppNavigator /> : <AuthNavigator />}
        </NavigationContainer>
    );
}
