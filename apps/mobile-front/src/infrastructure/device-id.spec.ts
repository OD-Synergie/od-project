import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockRandomUUID = jest.fn<() => string>();
jest.mock('expo-crypto', () => ({
    randomUUID: () => mockRandomUUID(),
}));

const mockGetDeviceId = jest.fn<() => Promise<string | null>>();
const mockSetDeviceId = jest.fn<(id: string) => Promise<void>>();
jest.mock('./storage/secure-store.storage', () => ({
    secureStorage: {
        getDeviceId: () => mockGetDeviceId(),
        setDeviceId: (id: string) => mockSetDeviceId(id),
        getTrustToken: jest.fn(() => Promise.resolve(null)),
        setTrustToken: jest.fn(() => Promise.resolve()),
        clearTrustToken: jest.fn(() => Promise.resolve()),
    },
}));

let getDeviceId: () => Promise<string>;

beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockSetDeviceId.mockResolvedValue(undefined);
    getDeviceId = require('./device-id').getDeviceId;
});

describe('getDeviceId', () => {
    it('returns the stored id without generating a new one', async () => {
        mockGetDeviceId.mockResolvedValue('stored-device-id-0123456789');

        await expect(getDeviceId()).resolves.toBe(
            'stored-device-id-0123456789',
        );
        expect(mockRandomUUID).not.toHaveBeenCalled();
        expect(mockSetDeviceId).not.toHaveBeenCalled();
    });

    it('generates, stores and returns a UUID on first use', async () => {
        mockGetDeviceId.mockResolvedValue(null);
        mockRandomUUID.mockReturnValue('11111111-2222-4333-8444-555555555555');

        await expect(getDeviceId()).resolves.toBe(
            '11111111-2222-4333-8444-555555555555',
        );
        expect(mockSetDeviceId).toHaveBeenCalledWith(
            '11111111-2222-4333-8444-555555555555',
        );
    });

    it('produces an id accepted by the back (16-128 chars, [A-Za-z0-9_-])', async () => {
        mockGetDeviceId.mockResolvedValue(null);
        mockRandomUUID.mockReturnValue('11111111-2222-4333-8444-555555555555');
        expect(await getDeviceId()).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    });

    it('memoizes: concurrent and later calls hit the storage once', async () => {
        mockGetDeviceId.mockResolvedValue(null);
        mockRandomUUID.mockReturnValue('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');

        const [a, b] = await Promise.all([getDeviceId(), getDeviceId()]);
        const c = await getDeviceId();

        expect(a).toBe(b);
        expect(b).toBe(c);
        expect(mockGetDeviceId).toHaveBeenCalledTimes(1);
        expect(mockRandomUUID).toHaveBeenCalledTimes(1);
        expect(mockSetDeviceId).toHaveBeenCalledTimes(1);
    });

    it('retries on the next call after a storage failure', async () => {
        mockGetDeviceId.mockRejectedValueOnce(new Error('keychain locked'));
        mockGetDeviceId.mockResolvedValueOnce('stored-device-id-0123456789');

        await expect(getDeviceId()).rejects.toThrow('keychain locked');
        await expect(getDeviceId()).resolves.toBe(
            'stored-device-id-0123456789',
        );
    });
});
