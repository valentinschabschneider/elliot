import { MemoryJob, MemoryQueue } from './memory-queue';

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('MemoryQueue', () => {
  let queue: MemoryQueue;
  /** Finishes the job with this data */
  let finish: Record<string, (error?: Error) => void>;

  beforeEach(() => {
    queue = new MemoryQueue();
    finish = {};
  });

  const process = (concurrency: number) =>
    queue.process(
      'print',
      concurrency,
      (job) =>
        new Promise((resolve, reject) => {
          finish[job.data] = (error) =>
            error ? reject(error) : resolve(`${job.data} result`);
        }),
    );
  const states = (jobs: MemoryJob[]) => jobs.map(({ state }) => state);

  it('keeps the result of a job', async () => {
    const completed = jest.fn();

    queue.on('completed', completed);
    process(1);

    const { id } = await queue.add('print', 'a', { jobId: 'some-id' });

    expect(id).toBe('some-id');
    expect(await (await queue.getJob(id)).isActive()).toBe(true);

    finish.a();
    await tick();

    const job = await queue.getJob(id);

    expect(await job.isCompleted()).toBe(true);
    expect(job.returnvalue).toBe('a result');
    expect(completed).toHaveBeenCalledWith(job, 'a result');
  });

  it('keeps the error of a job', async () => {
    const failed = jest.fn();
    const error = new Error('Nope');

    queue.on('failed', failed);
    process(1);

    const job = await queue.add('print', 'a');

    finish.a(error);
    await tick();

    expect(await job.getState()).toBe('failed');
    expect(job.failedReason).toBe('Nope');
    expect(failed).toHaveBeenCalledWith(job, error);
  });

  it('runs as many jobs at once as allowed, also after a failed one', async () => {
    process(2);

    const jobs = await Promise.all(
      ['a', 'b', 'c'].map((data) => queue.add('print', data)),
    );

    expect(states(jobs)).toEqual(['active', 'active', 'waiting']);

    finish.a(new Error('Nope'));
    await tick();

    expect(states(jobs)).toEqual(['failed', 'active', 'active']);
  });

  it('starts with the lowest priority number and keeps the order', async () => {
    process(1);

    const [, ...jobs] = await Promise.all([
      queue.add('print', 'first'),
      queue.add('print', 'low', { priority: 2 }),
      queue.add('print', 'high', { priority: 1 }),
      queue.add('print', 'high too', { priority: 1 }),
    ]);

    finish.first();
    await tick();
    expect(states(jobs)).toEqual(['waiting', 'active', 'waiting']);

    finish.high();
    await tick();
    expect(states(jobs)).toEqual(['waiting', 'completed', 'active']);
  });

  it('removes waiting and finished jobs, but not active ones', async () => {
    process(1);

    const active = await queue.add('print', 'a');
    const waiting = await queue.add('print', 'b');

    await expect(active.remove()).rejects.toThrow('is running');
    await waiting.remove();
    finish.a();
    await tick();
    await active.remove();

    expect(await queue.getJob(active.id)).toBeNull();
    expect(await queue.getJob(waiting.id)).toBeNull();
    expect(finish.b).toBeUndefined();
  });

  it('cleans up finished jobs after the period', async () => {
    process(1);

    const job = await queue.add('print', 'a');

    finish.a();
    await tick();

    await queue.clean(60000, 'completed');
    await queue.clean(0, 'failed');
    expect(await queue.getJob(job.id)).toBe(job);

    await queue.clean(0, 'completed');
    expect(await queue.getJob(job.id)).toBeNull();
  });
});
