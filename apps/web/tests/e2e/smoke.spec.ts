import { expect, test } from '@playwright/test';

test('login page renders sign in form', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByText('Sign in to AIEM')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});
