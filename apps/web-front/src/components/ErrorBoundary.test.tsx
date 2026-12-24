import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ErrorBoundary } from './ErrorBoundary';

// Suppress React error boundary console.error noise in test output
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

function CrashingComponent(): never {
  throw new Error('Test crash');
}

function WorkingComponent() {
  return <div>Content works</div>;
}

describe('ErrorBoundary', () => {
  it('should render children when no error', () => {
    render(
      <ErrorBoundary>
        <WorkingComponent />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Content works')).toBeInTheDocument();
  });

  it('should render fallback when child crashes', () => {
    render(
      <ErrorBoundary>
        <CrashingComponent />
      </ErrorBoundary>,
    );

    expect(
      screen.getByText('Une erreur inattendue est survenue'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retour/i })).toBeInTheDocument();
  });

  it('navigates home when the reload button is clicked', () => {
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      writable: true,
      configurable: true,
      value: { href: '' },
    });

    render(
      <ErrorBoundary>
        <CrashingComponent />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: /retour/i }));

    expect(window.location.href).toBe('/home');

    Object.defineProperty(window, 'location', {
      writable: true,
      configurable: true,
      value: originalLocation,
    });
  });
});
