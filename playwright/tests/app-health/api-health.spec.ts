import { test, expect } from '@playwright/test';

test('GET /api/health', async ({ request }) => {
  const response = await request.get('https://mondomain.localhost/api/health');
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  expect(body).toHaveProperty('status', 'ok');
});

test('GET /api/health/ready (DB reachable)', async ({ request }) => {
  const response = await request.get(
    'https://mondomain.localhost/api/health/ready',
  );
  expect(response.ok()).toBeTruthy();
});

test('GET /api/health/live', async ({ request }) => {
  const response = await request.get(
    'https://mondomain.localhost/api/health/live',
  );
  expect(response.ok()).toBeTruthy();
});
