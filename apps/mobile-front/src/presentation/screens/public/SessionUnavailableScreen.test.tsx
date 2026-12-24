import React from 'react';
import { describe, it, expect, jest } from '@jest/globals';
import { render, fireEvent } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { SessionUnavailableScreen } from './SessionUnavailableScreen';

describe('SessionUnavailableScreen (RNTL)', () => {
    it('retries on demand', async () => {
        const onRetry = jest.fn();
        const { getByTestId } = await render(
            <PaperProvider>
                <SessionUnavailableScreen onRetry={onRetry} />
            </PaperProvider>,
        );

        await fireEvent.press(getByTestId('session-retry-button'));

        expect(onRetry).toHaveBeenCalledTimes(1);
    });
});
