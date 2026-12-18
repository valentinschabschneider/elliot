import { EventEmitter } from 'node:events';

import { Logger } from '@nestjs/common';

type JobState = 'waiting' | 'active' | 'completed' | 'failed';
type Handler = (job: MemoryJob) => Promise<unknown>;

interface JobOptions {
  jobId?: string;
  priority?: number;
}

/** The part of a Bull job that Elliot uses. */
export class MemoryJob<T = any> {
  state: JobState = 'waiting';
  returnvalue: any = null;
  failedReason?: string;
  finishedOn?: number;

  private currentProgress: any = 0;

  constructor(
    private readonly queue: MemoryQueue,
    readonly id: string,
    readonly name: string,
    public data: T,
    readonly priority: number,
  ) {}

  async update(data: T): Promise<void> {
    this.data = data;
  }

  progress(): any;
  progress(value: any): Promise<void>;
  progress(value?: any): any {
    if (value === undefined) return this.currentProgress;

    this.currentProgress = value;

    return Promise.resolve();
  }

  async getState(): Promise<JobState> {
    return this.state;
  }

  async isActive(): Promise<boolean> {
    return this.state === 'active';
  }

  async isCompleted(): Promise<boolean> {
    return this.state === 'completed';
  }

  async remove(): Promise<void> {
    this.queue.remove(this);
  }
}

/**
 * Stands in for a Bull queue if Redis is not configured. The jobs are lost when
 * Elliot stops, and other instances don't know them.
 */
export class MemoryQueue extends EventEmitter {
  private readonly logger = new Logger(MemoryQueue.name);
  private readonly jobs = new Map<string, MemoryJob>();
  private readonly waiting: MemoryJob[] = [];
  private handler?: Handler;
  private freeSlots = 0;
  private lastId = 0;

  /** Called by Nest for the methods with `@Process`. */
  process(name: string, ...args: [Handler] | [number, Handler]): void {
    const handler = args.pop() as Handler;

    this.handler = handler;
    this.freeSlots = (args[0] as number) ?? 1;
    this.runNext();
  }

  async add<T>(
    name: string,
    data: T,
    { jobId, priority = 0 }: JobOptions = {},
  ): Promise<MemoryJob<T>> {
    const job = new MemoryJob(
      this,
      jobId ?? `${++this.lastId}`,
      name,
      data,
      priority,
    );

    this.jobs.set(job.id, job);

    // Lower numbers first, then the order in which they were added
    const index = this.waiting.findIndex((other) => other.priority > priority);

    this.waiting.splice(index === -1 ? this.waiting.length : index, 0, job);
    this.runNext();

    return job;
  }

  async getJob(id: string): Promise<MemoryJob | null> {
    return this.jobs.get(id) ?? null;
  }

  /** Removes the jobs that finished more than `grace` milliseconds ago. */
  async clean(grace: number, state: 'completed' | 'failed'): Promise<void> {
    for (const job of this.jobs.values()) {
      if (job.state === state && job.finishedOn <= Date.now() - grace) {
        this.jobs.delete(job.id);
      }
    }
  }

  remove(job: MemoryJob): void {
    if (job.state === 'active') {
      throw new Error(`Job ${job.id} is running and can't be removed`);
    }

    this.jobs.delete(job.id);

    const index = this.waiting.indexOf(job);

    if (index !== -1) this.waiting.splice(index, 1);
  }

  private runNext(): void {
    while (this.freeSlots > 0 && this.waiting.length > 0) {
      this.freeSlots--;
      void this.run(this.waiting.shift());
    }
  }

  private async run(job: MemoryJob): Promise<void> {
    job.state = 'active';

    try {
      job.returnvalue = (await this.handler(job)) ?? null;
      this.finish(job, 'completed', job.returnvalue);
    } catch (error) {
      job.failedReason = error.message;
      this.finish(job, 'failed', error);
    }

    this.freeSlots++;
    this.runNext();
  }

  private finish(
    job: MemoryJob,
    state: 'completed' | 'failed',
    result: unknown,
  ): void {
    job.state = state;
    job.finishedOn = Date.now();

    for (const listener of this.listeners(state)) {
      Promise.resolve(listener(job, result)).catch((error) =>
        this.logger.error(`Listener of job ${job.id} failed`, error.stack),
      );
    }
  }
}
