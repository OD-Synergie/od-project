import { test, expect } from '@playwright/test';
import {
  cleanDatabase,
  blockUser,
  createTestAdmin,
  createTestUser,
  disconnectPrisma,
} from '../helpers/db';
import { loginAdminUi } from '../helpers/auth';
import { hashPassword } from '../helpers/encryption';

test.describe('Admin - Users list', () => {
  const admin = { email: 'admin-list@example.com', password: 'Password123!' };
  const user = { email: 'user-list@example.com', password: 'Password123!' };

  test.beforeAll(async () => {
    await cleanDatabase();
    await createTestAdmin({
      email: admin.email,
      password: await hashPassword(admin.password),
      firstName: 'Ada',
      lastName: 'Admin',
    });
    await createTestUser({
      email: user.email,
      password: await hashPassword(user.password),
      firstName: 'Ulysse',
      lastName: 'User',
    });
  });

  test.afterAll(async () => {
    await cleanDatabase();
    await disconnectPrisma();
  });

  test('admin opens the users list and unblocks a user', async ({ page }) => {
    await blockUser(user.email);
    await loginAdminUi(page, admin.email, admin.password);

    await page.getByTestId('sidebar-menu-item-utilisateurs').click();

    await expect(page).toHaveURL('/admin/users');
    const table = page.getByTestId('users-table');
    await expect(table).toContainText(user.email);
    await expect(table).toContainText(admin.email);

    await page.getByRole('button', { name: 'Débloquer' }).click();
    await expect(page.getByTestId('user-status-blocked')).toHaveCount(0);

    const response = await page.request.get('/api/users');
    const { users } = await response.json();
    expect(users[0]).not.toHaveProperty('tokenVersion');
    expect(users[0]).not.toHaveProperty('password');
  });
});
