// Port RNTL (RNTL 14 + jest-expo) du test RgpdBanner. Spécificités :
// - RgpdBanner monte dans un Paper `Portal` → wrap `PaperProvider` (fournit le
//   Portal host).
// - RNTL 14 : `render`/`fireEvent` async (await partout).
// - Reveal différé par setTimeout(500) → fake timers ; les avances de temps
//   sont enveloppées dans `act` pour que React traite le setState.
import React from 'react';
import {
    describe,
    it,
    expect,
    jest,
    beforeEach,
    afterEach,
} from '@jest/globals';
import { render, fireEvent, act } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

const mockAuthState: {
    user: { role: unknown; userInfos?: { rgpdConsent: boolean } } | null;
    isAuthenticated: boolean;
    refresh: ReturnType<typeof jest.fn>;
} = { user: null, isAuthenticated: false, refresh: jest.fn() };

jest.mock('../hooks/useAuth', () => ({ useAuth: () => mockAuthState }));
jest.mock('../../infrastructure/api/users.api', () => ({
    updateRgpdConsent: jest.fn(),
}));

import { updateRgpdConsent } from '../../infrastructure/api/users.api';
import { RgpdBanner } from './RgpdBanner';
import { UserRole } from '../../types/auth';

const mockUpdate = updateRgpdConsent as unknown as ReturnType<typeof jest.fn>;

function renderBanner() {
    return render(
        <PaperProvider>
            <RgpdBanner />
        </PaperProvider>,
    );
}

async function advance(ms: number) {
    await act(async () => {
        jest.advanceTimersByTime(ms);
    });
}

beforeEach(() => {
    jest.useFakeTimers();
    mockUpdate.mockReset();
    mockAuthState.refresh = jest.fn(() => Promise.resolve(null));
});
afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
});

describe('RgpdBanner — stays hidden', () => {
    it('renders nothing when not authenticated', async () => {
        mockAuthState.isAuthenticated = false;
        mockAuthState.user = null;
        const { queryByTestId } = await renderBanner();
        await advance(600);
        expect(queryByTestId('rgpd-modal')).toBeNull();
    });

    it('renders nothing for an admin', async () => {
        mockAuthState.isAuthenticated = true;
        mockAuthState.user = { role: UserRole.ADMIN };
        const { queryByTestId } = await renderBanner();
        await advance(600);
        expect(queryByTestId('rgpd-modal')).toBeNull();
    });

    it('renders nothing for a user who already consented', async () => {
        mockAuthState.isAuthenticated = true;
        mockAuthState.user = {
            role: UserRole.USER,
            userInfos: { rgpdConsent: true },
        };
        const { queryByTestId } = await renderBanner();
        await advance(600);
        expect(queryByTestId('rgpd-modal')).toBeNull();
    });
});

describe('RgpdBanner — shown for an unconsented user', () => {
    beforeEach(() => {
        mockAuthState.isAuthenticated = true;
        mockAuthState.user = {
            role: UserRole.USER,
            userInfos: { rgpdConsent: false },
        };
    });

    it('appears after the 500ms delay', async () => {
        const { queryByTestId, getByTestId } = await renderBanner();
        expect(queryByTestId('rgpd-modal')).toBeNull();
        await advance(500);
        expect(getByTestId('rgpd-modal')).toBeTruthy();
    });

    it('also appears for a user with no userInfos', async () => {
        mockAuthState.user = { role: UserRole.USER };
        const { getByTestId } = await renderBanner();
        await advance(500);
        expect(getByTestId('rgpd-modal')).toBeTruthy();
    });

    it('records the consent and refreshes on accept', async () => {
        mockUpdate.mockResolvedValue(undefined);
        const { getByTestId } = await renderBanner();
        await advance(500);

        await fireEvent.press(getByTestId('rgpd-accept-button'));
        await act(async () => {});

        expect(mockUpdate).toHaveBeenCalledWith(true);
        expect(mockAuthState.refresh).toHaveBeenCalled();
    });

    it('re-shows the banner when persisting the consent fails', async () => {
        mockUpdate.mockRejectedValue(new Error('network'));
        const { getByTestId } = await renderBanner();
        await advance(500);

        await fireEvent.press(getByTestId('rgpd-accept-button'));
        await act(async () => {});

        // Le consentement a échoué → la bannière reste visible.
        expect(getByTestId('rgpd-modal')).toBeTruthy();
    });
});
