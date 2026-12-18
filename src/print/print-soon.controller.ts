import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Logger,
  MessageEvent,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  Sse,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ApiOkResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  Observable,
  concatMap,
  filter,
  from,
  interval,
  map,
  takeWhile,
} from 'rxjs';

import { ConfigService } from '@nestjs/config';
import { get } from 'env-var';
import { ApiKeyAuthGuard } from '../auth/api-key-auth.guard';
import { JobProgress } from '../queue/job-progress.enum';
import { PrintSoonCreateDto } from '../queue/print-soon-create.dto';
import { PrintSoonStatusDto } from '../queue/print-soon-status.dto';
import { PrinterQueueService } from '../queue/printer-queue.service';
import { RedisNotConfiguredException } from '../queue/redis.exception';
import { CollectService } from './collect.service';
import { PrintUrlCallbackOptionalDto } from './dto/print-url-callback-optional.dto';
import { CollectDto } from './dto/print-url-optional.dto';
import { AcceptPrintBody } from './print-body';
import type { PrintBody, PrintFiles } from './print-body';
import { PrintOptionsService } from './print-options.service';

const PRIORITY = 1;

@Controller('print/soon')
@ApiTags('print/soon')
export class PrintSoonController {
  private readonly logger = new Logger(PrintSoonController.name);

  constructor(
    private readonly printerQueueService: PrinterQueueService,
    private readonly collectService: CollectService,
    private readonly configService: ConfigService,
    private readonly printOptions: PrintOptionsService,
  ) {}

  @Post()
  @UseGuards(ApiKeyAuthGuard)
  @ApiSecurity('Api key')
  @AcceptPrintBody()
  @ApiOkResponse({
    description: 'Id of print job.',
    type: PrintSoonCreateDto,
  })
  async printSoonWithParamsPost(
    @Query(new ValidationPipe({ transform: true }))
    query: PrintUrlCallbackOptionalDto,
    @Body() body: PrintBody,
    @UploadedFiles() files?: PrintFiles,
  ): Promise<PrintSoonCreateDto> {
    if (get('REDIS_URL').asUrlObject() === undefined)
      throw new RedisNotConfiguredException();

    const job = await this.printerQueueService.addPrintJob(
      this.printOptions.create(query, body, files),
      PRIORITY,
    );

    return { id: job.id.toString() };
  }

  @Get('/jobs/:jobId')
  @ApiSecurity('Api key')
  @UseGuards(ApiKeyAuthGuard)
  @ApiOkResponse({
    description: 'Object that contains print job status information.',
    type: PrintSoonStatusDto,
  })
  async getJobInfo(@Param('jobId') jobId: string): Promise<PrintSoonStatusDto> {
    const job = await this.printerQueueService.getPrintJob(jobId);

    if (!job) throw new NotFoundException('Job not found');

    return this.printerQueueService.getPrintJobStatus(job);
  }

  @Sse('/jobs/:jobId/listen')
  @ApiSecurity('Api key')
  @UseGuards(ApiKeyAuthGuard)
  @ApiOkResponse({
    description: 'Object that contains print job status information.',
    type: PrintSoonStatusDto,
  })
  async listenJobInfo(
    @Param('jobId') jobId: string,
  ): Promise<Observable<MessageEvent>> {
    const job = await this.printerQueueService.getPrintJob(jobId);

    if (!job) throw new NotFoundException('Job not found');

    let lastStatus: PrintSoonStatusDto | undefined;

    return interval(500).pipe(
      concatMap(() =>
        from(this.getCurrentStatus(jobId)).pipe(
          map((status) => {
            if (
              status.state === lastStatus?.state &&
              status.error === lastStatus?.error
            )
              return null;

            lastStatus = status;
            return status;
          }),
        ),
      ),
      filter((status): status is PrintSoonStatusDto => status !== null),
      takeWhile(
        (status) =>
          status.state !== JobProgress.COMPLETED &&
          status.state !== 'failed' &&
          !status.error,
        true,
      ),
      map((status): MessageEvent => ({
        data: status,
      })),
    );
  }

  private async getCurrentStatus(jobId: string): Promise<PrintSoonStatusDto> {
    const job = await this.printerQueueService.getPrintJob(jobId);

    return job
      ? this.printerQueueService.getPrintJobStatus(job)
      : { state: 'removed', error: 'Job not found' };
  }

  @Get('/jobs/:jobId/collect')
  @UseGuards(ApiKeyAuthGuard)
  @ApiOkResponse({
    description: 'PDF file or HTML string depending on the job output type.',
  })
  async getJobResult(
    @Res({ passthrough: true }) response: Response,
    @Param('jobId') jobId: string,
    @Query(new ValidationPipe({ transform: true }))
    { cleanupJob }: CollectDto,
  ): Promise<StreamableFile | string> {
    this.logger.log(`Collecting job ${jobId}`);

    const job = await this.printerQueueService.getPrintJob(jobId);

    if (!job) throw new NotFoundException('Job not found');

    if (!(await job.isCompleted())) {
      throw new BadRequestException('Job not finished yet');
    }

    return this.collectService.buildCollectResponse(
      job.returnvalue,
      this.configService.get<boolean>('cleanupJobAfterCollected') || cleanupJob
        ? job
        : null,
      response,
    );
  }
}
