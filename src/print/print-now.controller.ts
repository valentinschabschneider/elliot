import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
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
import { PrintOptions } from '../whatever/print-options.interface';
import { PrintRunnerService } from '../whatever/print-runner.service';
import { assertOfflineInput } from './assert-offline-input';
import { CollectService } from './collect.service';
import { PrintDto } from './dto/print.dto';
import { scopeCookies } from './scope-cookies';

const PRIORITY = 2;

@Controller('print/now')
@ApiTags('print/now')
export class PrintNowController {
  private readonly logger = new Logger(PrintNowController.name);

  constructor(
    private readonly printerQueueService: PrinterQueueService,
    private readonly collectService: CollectService,
    private readonly printRunner: PrintRunnerService,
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
    @Query(new ValidationPipe({ transform: true }))
    {
      outputType,
      url,
      additionalScripts,
      timeout,
      injectPolyfill,
      httpHeaders,
      cookies,
      compressionLevel,
      offline,
    }: PrintDto,
    @Body() html: string,
  ): Promise<StreamableFile | string> {
    assertOfflineInput({ offline, url, additionalScripts });

    if (url === undefined && (typeof html !== 'string' || html === '')) {
      throw new BadRequestException(
        'You have to set either url or html parameter.',
      );
    } else if (url !== undefined) {
      if (typeof html === 'string' && html !== '') {
        throw new BadRequestException(
          "You can't use both url and html parameters.",
        );
      } else {
        html = undefined;
      }
    }

    const options: PrintOptions = {
      input: { url, html },
      outputType,
      additionalScripts,
      timeout,
      injectPolyfill,
      httpHeaders,
      cookies: scopeCookies(cookies, url),
      compressionLevel,
      offline,
    };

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
