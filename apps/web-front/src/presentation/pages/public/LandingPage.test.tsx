import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LandingPage } from './LandingPage';

describe('LandingPage', () => {
  it('renders the welcome heading', () => {
    render(<LandingPage />);
    expect(
      screen.getByRole('heading', { name: 'Bienvenue sur OD Project' }),
    ).toBeInTheDocument();
  });

  it('leaves login and signup to the header', () => {
    render(<LandingPage />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
