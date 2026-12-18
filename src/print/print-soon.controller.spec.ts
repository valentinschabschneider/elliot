import { lastValueFrom, toArray } from 'rxjs';

import { PrintSoonController } from './print-soon.controller';

async function listen(
  ...statuses: ({ state: string; error?: string } | null)[]
) {
  const queue = {
    getPrintJob: jest.fn(async () =>
      statuses.length ? statuses.shift() : null,
    ),
    getPrintJobStatus: jest.fn(async (job) => job),
  };
  const controller = new PrintSoonController(queue as any, null, null, null);
  const events = await controller.listenJobInfo('id');

  return (await lastValueFrom(events.pipe(toArray()))).map(({ data }) => data);
}

describe('PrintSoonController.listenJobInfo', () => {
  // The first job is only used to check that it exists
  const active = { state: 'rendering' };

  it('ends when the job completes', async () => {
    const done = { state: 'completed' };

    await expect(listen(active, active, done)).resolves.toEqual([active, done]);
  });

  it('ends when the job fails', async () => {
    const failed = { state: 'failed', error: 'Nope' };

    await expect(listen(active, active, failed)).resolves.toEqual([
      active,
      failed,
    ]);
  });

  it('ends when the job is removed', async () => {
    await expect(listen(active, active, null)).resolves.toEqual([
      active,
      { state: 'removed', error: 'Job not found' },
    ]);
  });
});
