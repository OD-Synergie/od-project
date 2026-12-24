import React, { useContext } from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent } from '@testing-library/react-native';
import { Pressable, Text, Alert } from 'react-native';
import { ErrorProvider, ErrorContext } from './ErrorProvider';

function TestConsumer() {
    const ctx = useContext(ErrorContext);
    return (
        <Pressable
            testID="trigger"
            onPress={() => ctx?.handleError('Test error')}
        >
            <Text>trigger</Text>
        </Pressable>
    );
}

describe('ErrorProvider', () => {
    beforeEach(() => {
        jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    });

    it('should show alert on handleError', async () => {
        const { getByTestId } = await render(
            <ErrorProvider>
                <TestConsumer />
            </ErrorProvider>,
        );

        await fireEvent.press(getByTestId('trigger'));

        expect(Alert.alert).toHaveBeenCalledWith('Erreur', 'Test error');
    });
});
