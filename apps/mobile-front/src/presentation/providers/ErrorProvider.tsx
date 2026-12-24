import React, { createContext, useCallback } from 'react';
import { Alert } from 'react-native';
import type { ErrorHandlerPort } from '../../domain/ports/error-handler.port';

export type ErrorContextType = ErrorHandlerPort;

export const ErrorContext = createContext<ErrorContextType | null>(null);

export function ErrorProvider({ children }: { children: React.ReactNode }) {
    // Stryker disable ArrayDeclaration: tableau de dépendances constant dans les deux cas, même fonction mémorisée
    const handleError = useCallback((message: string) => {
        Alert.alert('Erreur', message);
    }, []);
    // Stryker restore ArrayDeclaration

    return (
        <ErrorContext.Provider value={{ handleError }}>
            {children}
        </ErrorContext.Provider>
    );
}
