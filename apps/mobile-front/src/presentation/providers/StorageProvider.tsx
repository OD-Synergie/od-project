import React, { createContext } from 'react';
import type { SecureStoragePort } from '../../domain/ports/secure-storage.port';

export const StorageContext = createContext<SecureStoragePort | null>(null);

interface StorageProviderProps {
    children: React.ReactNode;
    storage: SecureStoragePort;
}

export function StorageProvider({ storage, children }: StorageProviderProps) {
    return (
        <StorageContext.Provider value={storage}>
            {children}
        </StorageContext.Provider>
    );
}
