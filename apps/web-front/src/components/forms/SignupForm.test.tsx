import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const navigate = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: navigate }) }));
vi.mock('@api/auth.api', () => ({ signup: vi.fn() }));

import { signup } from '@api/auth.api';
import { SignupForm } from './SignupForm';

const mockSignup = signup as unknown as ReturnType<typeof vi.fn>;
const VALID_PWD = 'Password123!';

beforeEach(() => {
  navigate.mockReset();
  mockSignup.mockReset();
});

async function fillValidForm(birthdate = '1990-05-15') {
  const user = userEvent.setup();
  await user.type(screen.getByTestId('signup-firstname-input'), 'Alice');
  await user.type(screen.getByTestId('signup-lastname-input'), 'Doe');
  await user.click(screen.getByTestId('signup-gender-female'));
  await user.type(screen.getByTestId('signup-birthdate-input'), birthdate);
  await user.type(
    screen.getByTestId('signup-email-input'),
    'alice@example.com',
  );
  await user.type(screen.getByTestId('signup-password-input'), VALID_PWD);
  await user.click(screen.getByTestId('signup-submit-button'));
}

describe('SignupForm', () => {
  it('shows validation errors and does not submit when fields are empty', async () => {
    const user = userEvent.setup();
    render(<SignupForm />);

    await user.click(screen.getByTestId('signup-submit-button'));

    expect(screen.getByText(/le prénom est requis/i)).toBeInTheDocument();
    expect(mockSignup).not.toHaveBeenCalled();
  });

  it('submits the full payload and redirects to /login with the verify flag', async () => {
    mockSignup.mockResolvedValue({ data: {} });
    render(<SignupForm />);

    await fillValidForm();

    await waitFor(() =>
      expect(mockSignup).toHaveBeenCalledWith({
        email: 'alice@example.com',
        password: VALID_PWD,
        firstName: 'Alice',
        lastName: 'Doe',
        gender: 'FEMALE',
        birthdate: '1990-05-15',
      }),
    );
    // Ouverture directe de la saisie du code (email dans le fragment, jamais
    // envoyé au serveur).
    expect(navigate).toHaveBeenCalledWith(
      '/verify-email#email=alice%40example.com',
    );
  });

  it('shows the server error message when signup fails', async () => {
    mockSignup.mockRejectedValue({ userMessage: 'Cet email est déjà utilisé' });
    render(<SignupForm />);

    await fillValidForm();

    expect(await screen.findByTestId('signup-error-alert')).toHaveTextContent(
      'Cet email est déjà utilisé',
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it('refuses a user under 15 with the exact message and does not submit', async () => {
    const user = userEvent.setup();
    render(<SignupForm />);
    const today = new Date();
    const tenYearsAgo = `${today.getUTCFullYear() - 10}-${String(today.getUTCMonth() + 1).padStart(2, '0')}-${String(today.getUTCDate()).padStart(2, '0')}`;

    await user.type(screen.getByTestId('signup-firstname-input'), 'Alice');
    await user.type(screen.getByTestId('signup-lastname-input'), 'Doe');
    await user.click(screen.getByTestId('signup-gender-female'));
    await user.type(screen.getByTestId('signup-birthdate-input'), tenYearsAgo);
    await user.type(
      screen.getByTestId('signup-email-input'),
      'alice@example.com',
    );
    await user.type(screen.getByTestId('signup-password-input'), VALID_PWD);
    await user.click(screen.getByTestId('signup-submit-button'));

    expect(
      screen.getByText('Vous devez avoir au moins 15 ans'),
    ).toBeInTheDocument();
    expect(mockSignup).not.toHaveBeenCalled();
  });

  it('refuses a birthdate in the future with our message, not the browser one', async () => {
    render(<SignupForm />);

    await fillValidForm('2999-01-01');

    expect(
      screen.getByText('La date de naissance ne peut pas être dans le futur'),
    ).toBeInTheDocument();
    expect(mockSignup).not.toHaveBeenCalled();
  });
});
