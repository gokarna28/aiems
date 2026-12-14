import { processSyncJob } from '../src/processors/stubs';

describe('Worker stub processors', () => {
  it('acknowledges sync jobs with tenant metadata', async () => {
    const res = await processSyncJob({
      id: 'job-1',
      data: {
        organizationId: 'org-1',
        storeId: 'store-1',
        syncType: 'incremental',
      },
    } as never);

    expect(res).toEqual({
      queue: 'sync',
      jobId: 'job-1',
      organizationId: 'org-1',
      storeId: 'store-1',
      status: 'phase1_stub_acknowledged',
    });
  });
});
