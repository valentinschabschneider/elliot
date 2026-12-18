import { InjectQueue } from '@nestjs/bull';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { Job, Queue } from 'bull';
import { v4 as uuid } from 'uuid';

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
      jobId: uuid(),
      priority,
      attempts: 1,
    });

    return job;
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
    const { url } = job.data.input ?? {};

    await job.update({
      ...job.data,
      input: { url },
      cookies: [],
      // The callback is sent with the same headers
      httpHeaders: job.data.callbackUrl ? job.data.httpHeaders : {},
    });
  }

  public async removeHttpHeaders(job: Job<PrintOptions>): Promise<void> {
    await job.update({ ...job.data, httpHeaders: {} });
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
