import { useContext } from 'react';
import { StorageContext } from '../providers/StorageProvider';
import type { SecureStoragePort } from '../../domain/ports/secure-storage.port';

export function useStorage(): SecureStoragePort {
    const context = useContext(StorageContext);
    if (!context) {
        throw new Error('useStorage must be used within a StorageProvider');
    }
    return context;
}
