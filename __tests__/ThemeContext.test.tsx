import React from 'react';
import { Text } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { ThemeProvider, useTheme } from '@/context/ThemeContext';

const Consumer = () => {
    const { isDark, toggleTheme } = useTheme();
    return (
        <>
            <Text testID="mode">{isDark ? 'dark' : 'light'}</Text>
            <Text testID="toggle" onPress={toggleTheme}>toggle</Text>
        </>
    );
};

describe('ThemeContext', () => {
    it('toggles theme state', async () => {
        const { getByTestId } = await render(
            <ThemeProvider>
                <Consumer />
            </ThemeProvider>
        );

        expect(getByTestId('mode').props.children).toBe('light');
        fireEvent.press(getByTestId('toggle'));

        await waitFor(() => {
            expect(getByTestId('mode').props.children).toBe('dark');
        });
    });
});