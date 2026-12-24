import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Footer } from './Footer';

describe('Footer', () => {
  it('renders the copyright line', () => {
    render(<Footer />);
    expect(screen.getByTestId('footer')).toHaveTextContent('© 2026 OD Project');
  });
});
