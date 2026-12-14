import { StoresService } from '../src/modules/stores/stores.service';

describe('StoresService (unit)', () => {
  it('throws ConflictException if domain already exists in organization', async () => {
    const fakeDb = {
      select: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockResolvedValue([{ id: 'existing-store' }]),
          }),
        }),
      }),
    };

    const service = new StoresService(fakeDb as never, {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://aiem:aiem_dev_password@localhost:5432/aiem',
      REDIS_URL: 'redis://localhost:6379',
      BETTER_AUTH_SECRET: 'test-secret-key-at-least-16-chars',
      BETTER_AUTH_URL: 'http://localhost:3000',
      CREDENTIALS_ENCRYPTION_KEY:
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      API_PORT: 4000,
      WEB_URL: 'http://localhost:3000',
    });

    await expect(
      service.registerStore(
        { userId: 'u1', organizationId: 'org1', role: 'owner' },
        {
          name: 'Shop',
          platform: 'woocommerce',
          domain: 'shop.example.com',
          currency: 'USD',
          timezone: 'UTC',
        },
      ),
    ).rejects.toThrow('already registered');
  });
});
