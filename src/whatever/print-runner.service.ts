import { Injectable, Logger } from '@nestjs/common';

import { PrintStep } from '../pagedjs/print-step.enum';
import { JobReturnValue } from '../queue/job-return-value.interface';
import { PrintOptions } from './print-options.interface';
import { PrintServiceFactory } from './print.service.factory';

/** Runs a print and logs how it went, with and without the queue. */
@Injectable()
export class PrintRunnerService {
  private readonly logger = new Logger(PrintRunnerService.name);

  constructor(private readonly printServiceFactory: PrintServiceFactory) {}

  async run(
    id: string,
    options: PrintOptions,
    currentStepCallback: (step: PrintStep) => void,
  ): Promise<JobReturnValue> {
    const { outputType } = options;
    const start = performance.now();
    const duration = () => `${Math.round(performance.now() - start)} ms`;

    this.logger.log(`Print ${id} started (${outputType})`);

    try {
      const data = await this.printServiceFactory
        .create(outputType)
        .print(
          options.input,
          options.additionalScripts,
          options.timeout,
          options.injectPolyfill,
          options.httpHeaders,
          options.cookies,
          currentStepCallback,
          options.compressionLevel,
          options.offline,
        );

      this.logger.log(`Print ${id} finished after ${duration()}`);

      return { data, outputType };
    } catch (error) {
      this.logger.error(
        `Print ${id} failed after ${duration()}: ${error.message}`,
        // The cause is where it really happened
        error.cause?.stack ?? error.stack,
      );

      throw error;
    }
  }
}
