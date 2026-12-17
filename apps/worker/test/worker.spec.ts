import {
  processAnalyticsJob,
  processNotificationJob,
} from '../src/processors/stubs';

describe('Worker background processors', () => {
  it('acknowledges analytics jobs with tenant metadata', async () => {
    const res = await processAnalyticsJob({
      id: 'job-1',
      data: {
        organizationId: 'org-1',
        storeId: 'store-1',
        windowDays: 30,
      },
    } as never);

    expect(res).toEqual({
      queue: 'analytics',
      jobId: 'job-1',
      organizationId: 'org-1',
      storeId: 'store-1',
      status: 'phase1_stub_acknowledged',
    });
  });

  it('acknowledges notification jobs with tenant metadata', async () => {
    const res = await processNotificationJob({
      id: 'job-2',
      data: {
        organizationId: 'org-1',
        storeId: 'store-1',
        channel: 'in_app',
        title: 'Test',
      },
    } as never);

    expect(res).toEqual({
      queue: 'notifications',
      jobId: 'job-2',
      organizationId: 'org-1',
      channel: 'in_app',
      status: 'phase1_stub_acknowledged',
    });
  });
});
