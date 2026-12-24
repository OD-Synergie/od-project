import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Dialog } from './dialog';

describe('Dialog', () => {
  it('affiche une modale nommée par son titre, avec son contenu', () => {
    render(
      <Dialog title="Confirmer" data-testid="test-dialog">
        <p>Contenu</p>
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Confirmer' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('data-testid', 'test-dialog');
    expect(
      screen.getByRole('heading', { name: 'Confirmer' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Contenu')).toBeInTheDocument();
  });

  it('limite sa hauteur et fait défiler son contenu (petits écrans, clavier ouvert)', () => {
    render(
      <Dialog title="Long" data-testid="test-dialog">
        <p>Contenu</p>
      </Dialog>,
    );
    expect(screen.getByTestId('test-dialog')).toHaveClass(
      'max-h-[90vh]',
      'overflow-y-auto',
    );
  });

  it('se ferme par un clic sur le fond', () => {
    const onDismiss = vi.fn();
    render(
      <Dialog title="Fermable" onDismiss={onDismiss} data-testid="test-dialog">
        <p>Contenu</p>
      </Dialog>,
    );
    const backdrop = screen.getByTestId('test-dialog')
      .previousElementSibling as HTMLElement;
    fireEvent.click(backdrop);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('ne se ferme pas par un clic à l’intérieur', () => {
    const onDismiss = vi.fn();
    render(
      <Dialog title="Fermable" onDismiss={onDismiss} data-testid="test-dialog">
        <p>Contenu</p>
      </Dialog>,
    );
    fireEvent.click(screen.getByText('Contenu'));
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
