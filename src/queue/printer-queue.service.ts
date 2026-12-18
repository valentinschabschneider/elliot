import { randomUUID } from 'node:crypto';

import { InjectQueue } from '@nestjs/bull';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { Job, Queue } from 'bull';

import { get } from 'env-var';
import { PrintOptions } from '../whatever/print-options.interface'; // TODO: mabye put somewhere else
import { PrintStatus } from './print-status.interface';

@Injectable()
export class PrinterQueueService {
  private readonly logger = new Logger(PrinterQueueService.name);

  constructor(
    @InjectQueue('printer') private printerQueue: Queue,
    @InjectQueue('callbacker') private callbackerQueue: Queue,
    private readonly configService: ConfigService,
  ) {}

  public async addPrintJob(
    options: PrintOptions,
    priority: number,
  ): Promise<Job> {
    const job = await this.printerQueue.add('print', options, {
      jobId: randomUUID(),
      priority,
      attempts: 1,
    });

    return job;
  }

  /** Fails if Redis can't be reached. */
  public async ping(): Promise<void> {
    await this.printerQueue.client.ping();
  }

  public async getPrintJob(id: string): Promise<Job> {
    const job = await this.printerQueue.getJob(id);

    return job;
  }

  /**
   * Drops the document and everything that gives access to it from a job that
   * doesn't need them anymore.
   */
  public async removeInput(job: Job<PrintOptions>): Promise<void> {
    const { input, pdfa } = job.data;

    await job.update({
      ...job.data,
      input: { url: input?.url },
      pdfa: pdfa && { level: pdfa.level },
      cookies: [],
      httpHeaders: {},
    });
  }

  public async getPrintJobStatus(job: Job): Promise<PrintStatus> {
    return {
      state: (await job.isActive())
        ? (await job.progress()) == 0
          ? 'starting'
          : await job.progress()
        : await job.getState(),
      error: job.failedReason,
    };
  }

  public async removePrintJob(job: Job): Promise<void> {
    this.logger.debug(`Removing job ${job.id}`);

    return job.remove();
  }

  @Cron('0 * * * * *')
  async handleCron() {
    if (get('REDIS_URL').asUrlObject() !== undefined) {
      this.logger.log('Clean printer queue');

      const persistPeriod = this.configService.get<number>('persistPeriod');

      await Promise.all([
        this.printerQueue.clean(persistPeriod, 'completed'),
        this.printerQueue.clean(persistPeriod, 'failed'),
        this.callbackerQueue.clean(persistPeriod, 'completed'),
        this.callbackerQueue.clean(persistPeriod, 'failed'),
      ]);
    }
  }
}
