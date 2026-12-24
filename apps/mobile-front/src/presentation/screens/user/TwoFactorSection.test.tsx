import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider, Portal } from 'react-native-paper';
import { TwoFactorSection } from './TwoFactorSection';

jest.mock('../../../infrastructure/api/auth.api', () => ({
    setTwoFactor: jest.fn(),
}));

import { setTwoFactor } from '../../../infrastructure/api/auth.api';

const mockedSet = setTwoFactor as jest.MockedFunction<typeof setTwoFactor>;
const onChanged = jest.fn<() => Promise<void>>();

function renderSection(
    enabled: boolean,
    mandatory = false,
    method: 'EMAIL' | 'TOTP' = 'EMAIL',
) {
    return render(
        <PaperProvider>
            <Portal.Host>
                <TwoFactorSection
                    enabled={enabled}
                    mandatory={mandatory}
                    method={method}
                    onChanged={onChanged}
                />
            </Portal.Host>
        </PaperProvider>,
    );
}

describe('TwoFactorSection (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        onChanged.mockResolvedValue(undefined);
    });

    it('enables immediately, without asking for the password', async () => {
        mockedSet.mockResolvedValue({ twoFactorEnabled: true });

        const { getByTestId, queryByTestId } = await renderSection(false);
        await fireEvent.press(getByTestId('two-factor-enabled-radio'));

        await waitFor(() => expect(onChanged).toHaveBeenCalled());
        expect(mockedSet).toHaveBeenCalledWith(true);
        expect(queryByTestId('two-factor-password-input')).toBeNull();
    });

    it('asks for the password to disable, then disables', async () => {
        mockedSet.mockResolvedValue({ twoFactorEnabled: false });

        const { getByTestId, findByTestId } = await renderSection(true);
        await fireEvent.press(getByTestId('two-factor-disabled-radio'));
        expect(mockedSet).not.toHaveBeenCalled();

        await fireEvent.changeText(
            await findByTestId('two-factor-password-input'),
            'secret',
        );
        await fireEvent.press(getByTestId('two-factor-confirm-disable-button'));

        await waitFor(() => expect(onChanged).toHaveBeenCalled());
        expect(mockedSet).toHaveBeenCalledWith(false, 'secret');
    });

    it('keeps the dialog open on a wrong password (INVALID_PASSWORD)', async () => {
        mockedSet.mockRejectedValue({
            errorCode: 'INVALID_PASSWORD',
            userMessage: 'Mot de passe incorrect',
        });

        const { getByTestId, findByTestId } = await renderSection(true);
        await fireEvent.press(getByTestId('two-factor-disabled-radio'));
        await fireEvent.changeText(
            await findByTestId('two-factor-password-input'),
            'wrong',
        );
        await fireEvent.press(getByTestId('two-factor-confirm-disable-button'));

        expect(await findByTestId('two-factor-dialog-error')).toBeTruthy();
        expect(getByTestId('two-factor-password-input')).toBeTruthy();
        expect(onChanged).not.toHaveBeenCalled();
    });

    it('shows an error when enabling fails', async () => {
        mockedSet.mockRejectedValue(new Error('boom'));

        const { getByTestId, findByTestId } = await renderSection(false);
        await fireEvent.press(getByTestId('two-factor-enabled-radio'));

        expect(await findByTestId('two-factor-settings-error')).toBeTruthy();
        expect(onChanged).not.toHaveBeenCalled();
    });

    it('locks the choice for an administrator', async () => {
        const { getByTestId } = await renderSection(true, true);

        expect(getByTestId('two-factor-mandatory-note')).toBeTruthy();
        await fireEvent.press(getByTestId('two-factor-disabled-radio'));
        expect(mockedSet).not.toHaveBeenCalled();
    });

    it("shows an administrator's method read-only, managed from the website", async () => {
        const { getByTestId } = await renderSection(true, true, 'TOTP');

        expect(getByTestId('two-factor-method')).toHaveTextContent(
            /application d'authentification\..*site web/,
        );
    });

    it('shows no method to a user', async () => {
        const { queryByTestId } = await renderSection(true);
        expect(queryByTestId('two-factor-method')).toBeNull();
    });
});
