import {
  InjectQueue,
  OnQueueCompleted,
  OnQueueFailed,
  Process,
  Processor,
} from '@nestjs/bull';
import type { Job, Queue } from 'bull';
import { get } from 'env-var';

import { Logger } from '@nestjs/common';
import { PrintStep } from '../pagedjs/print-step.enum';
import { PrintOptions } from '../whatever/print-options.interface';
import { PrintRunnerService } from '../whatever/print-runner.service';
import { JobReturnValue } from './job-return-value.interface';
import { PrinterQueueService } from './printer-queue.service';

@Processor({ name: 'printer' })
export class PrinterQueueConsumer {
  private readonly logger = new Logger(PrinterQueueConsumer.name);

  constructor(
    private readonly printRunner: PrintRunnerService,
    private readonly printerQueueService: PrinterQueueService,
    @InjectQueue('callbacker') private callbackerQueue: Queue,
  ) {}

  @Process({
    name: 'print',
    concurrency: get('QUEUE_CONCURRENCY').default(1).asIntPositive(), // TODO: hmmmmmmmmm
  })
  async transcode(job: Job<PrintOptions>): Promise<JobReturnValue> {
    try {
      return await this.printRunner.run(
        job.id.toString(),
        job.data,
        async (step: PrintStep) => await job.progress(step.toString()),
      );
    } finally {
      await this.printerQueueService.removeInput(job);
    }
  }

  @OnQueueCompleted({ name: 'print' })
  completedHandler(job: Job) {
    this.processHandler(job);
  }

  @OnQueueFailed({ name: 'print' })
  async failedHandler(job: Job, e: Error) {
    // The stack is already logged, unless the job stalled
    this.logger.error(`Job ${job.id} failed: ${e.message}`);

    // Also needed here, stalled jobs fail without getting back to transcode
    await this.printerQueueService
      .removeInput(job)
      .catch((error) =>
        this.logger.warn(
          `Could not remove input of job ${job.id}: ${error.message}`,
        ),
      );

    this.processHandler(job);
  }

  private processHandler(job: Job) {
    if (job.data.callbackUrl) {
      this.logger.log(`Addin callback job for print job ${job.id}`);

      this.callbackerQueue.add('callback', job.id);
    }
  }
}
