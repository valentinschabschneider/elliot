import { Injectable, Logger } from '@nestjs/common';
import { Response } from 'express';

import { PagedJsService } from '../pagedjs/pagedjs.service';
import { PrintStep } from '../pagedjs/print-step.enum';
import { PreviewService } from '../preview/preview.service';
import { PrintMedia } from './print-media.enum';
import { PrintOptions } from './print-options.interface';
import { IPrintService } from './print.service.interface';

@Injectable()
export class PrintHtmlService implements IPrintService {
  private readonly logger = new Logger(PrintHtmlService.name);

  constructor(
    private readonly pagedjsService: PagedJsService,
    private readonly previewService: PreviewService,
  ) {}

  async print(
    options: PrintOptions,
    currentStepCallback: (step: PrintStep) => void,
  ): Promise<string> {
    const preview = true;

    if (options.compressionLevel > 0) {
      this.logger.warn(
        'HTML compression is not supported and will be ignored.',
      );
    }

    return this.pagedjsService.generateHTML(
      options.input,
      this.pagedjsService.createPrinter(
        {
          additionalScripts: options.additionalScripts,
          timeout: options.timeout,
          emulateMedia: (preview
            ? PrintMedia.SCREEN
            : PrintMedia.PRINT
          ).toString(),
          closeAfter: false,
          disableScriptInjection: !options.injectPolyfill,
          extraHTTPHeaders: options.httpHeaders,
          extraCookies: options.cookies,
          offline: options.offline,
        },
        currentStepCallback,
      ),
      currentStepCallback,
      ...(preview
        ? [this.previewService.getStyles(), this.previewService.getScripts()]
        : []),
    );
  }

  public createResponse(data: any, response: Response): string {
    response.contentType('text/html');

    return data;
  }
}
