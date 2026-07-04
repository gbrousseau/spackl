import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { useFrameworkReady } from '@/hooks/useFrameworkReady';

const TestComp = () => {
    useFrameworkReady();
    return null;
};

describe('useFrameworkReady', () => {
    it('calls window.frameworkReady when present', async () => {
        const spy = jest.fn();
        const g = globalThis as any;
        g.window = g.window || {};
        g.window.frameworkReady = spy;

        render(<TestComp />);
        await waitFor(() => {
            expect(spy).toHaveBeenCalledTimes(1);
        });
    });
});