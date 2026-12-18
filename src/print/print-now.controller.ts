import { randomUUID } from 'node:crypto';

import {
  Body,
  Controller,
  InternalServerErrorException,
  Logger,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';

import { get } from 'env-var';
import { ApiKeyAuthGuard } from '../auth/api-key-auth.guard';
import { PrinterQueueService } from '../queue/printer-queue.service';
import { PrintRunnerService } from '../whatever/print-runner.service';
import { CollectService } from './collect.service';
import { PrintDto } from './dto/print.dto';
import { PrintOptionsService } from './print-options.service';

const PRIORITY = 2;

@Controller('print/now')
@ApiTags('print/now')
export class PrintNowController {
  private readonly logger = new Logger(PrintNowController.name);

  constructor(
    private readonly printerQueueService: PrinterQueueService,
    private readonly collectService: CollectService,
    private readonly printRunner: PrintRunnerService,
    private readonly printOptions: PrintOptionsService,
  ) {}

  @Post()
  @UseGuards(ApiKeyAuthGuard)
  @ApiSecurity('Api key')
  @ApiConsumes('text/html')
  @ApiBody({ required: false })
  @ApiOkResponse({
    description: 'PDF file or HTML string depending on the job output type.',
  })
  // @ApiProduces('application/pdf')
  async printNowPdfWithParamsPost(
    @Res({ passthrough: true }) response: Response,
    @Query(new ValidationPipe({ transform: true })) query: PrintDto,
    @Body() html: string,
  ): Promise<StreamableFile | string> {
    const options = this.printOptions.create(query, html);

    if (get('REDIS_URL').asUrlObject() !== undefined) {
      const job = await this.printerQueueService.addPrintJob(options, PRIORITY);

      let jobReturnValue = null;

      try {
        jobReturnValue = await job.finished();
      } catch (e) {
        // Nobody knows the id of this job, so it can't be looked up later
        await this.printerQueueService
          .removePrintJob(job)
          .catch((error) =>
            this.logger.warn(
              `Could not remove job ${job.id}: ${error.message}`,
            ),
          );

        throw new InternalServerErrorException(e.message);
      }

      return this.collectService.buildCollectResponse(
        jobReturnValue,
        job,
        response,
      );
    } else {
      return this.collectService.buildCollectResponse(
        await this.printRunner.run(randomUUID(), options, () => undefined),
        null,
        response,
      );
    }
  }
}
