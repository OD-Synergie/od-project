import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { ChangePasswordSection } from './ChangePasswordSection';

jest.mock('../../../application/usecases/auth/change-password.usecase', () => ({
    changePasswordUseCase: jest.fn(),
}));
const mockStorage = {};
jest.mock('../../hooks/useStorage', () => ({ useStorage: () => mockStorage }));

import { changePasswordUseCase } from '../../../application/usecases/auth/change-password.usecase';

const mockedChange = jest.mocked(changePasswordUseCase);
const OLD = 'Ancien-mdp-123!';
const NEW = 'Nouveau-mdp-456!';

async function submit(current: string, next: string, confirm = next) {
    const utils = await render(
        <PaperProvider>
            <ChangePasswordSection />
        </PaperProvider>,
    );
    const values = {
        currentPassword: current,
        newPassword: next,
        confirmPassword: confirm,
    };
    for (const [field, value] of Object.entries(values)) {
        await fireEvent.changeText(
            utils.getByTestId(`change-password-${field}-input`),
            value,
        );
    }
    await fireEvent.press(utils.getByTestId('change-password-submit'));
    return utils;
}

describe('ChangePasswordSection (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('changes the password, confirms it and empties the form', async () => {
        mockedChange.mockResolvedValue(undefined);

        const { findByTestId, getByTestId } = await submit(OLD, NEW);

        expect(await findByTestId('change-password-success')).toBeTruthy();
        expect(mockedChange).toHaveBeenCalledWith({
            currentPassword: OLD,
            newPassword: NEW,
            storage: mockStorage,
        });
        expect(
            getByTestId('change-password-currentPassword-input').props.value,
        ).toBe('');
    });

    it.each([
        ['a weak password', [OLD, 'faible', 'faible']],
        ['the same password', [OLD, OLD, OLD]],
        ['a wrong confirmation', [OLD, NEW, 'autre']],
    ])('refuses %s without calling the API', async (_case, values) => {
        const [current, next, confirm] = values as [string, string, string];

        const { findByTestId } = await submit(current, next, confirm);

        expect(await findByTestId('change-password-error')).toBeTruthy();
        expect(mockedChange).not.toHaveBeenCalled();
    });

    it('shows the reason given by the server', async () => {
        mockedChange.mockRejectedValue({
            errorCode: 'INVALID_PASSWORD',
            userMessage: 'Mot de passe incorrect',
        });

        const { findByText, queryByTestId } = await submit(OLD, NEW);

        expect(await findByText('Mot de passe incorrect')).toBeTruthy();
        expect(queryByTestId('change-password-success')).toBeNull();
    });
});
