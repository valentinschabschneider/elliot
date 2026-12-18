import { Injectable, Logger, StreamableFile } from '@nestjs/common';
import { compress as compressPDF, Resolution } from 'compress-pdf';
import { Response } from 'express';

import { PagedJsService } from '../pagedjs/pagedjs.service';
import { PrintStep } from '../pagedjs/print-step.enum';
import { PrintOptions } from './print-options.interface';
import { IPrintService } from './print.service.interface';

// The image quality is what Ghostscript uses for the resolution by default
const compressionLevels: Record<
  number,
  { resolution: Resolution; imageQuality: number }
> = {
  1: { resolution: 'default', imageQuality: 300 },
  2: { resolution: 'prepress', imageQuality: 300 },
  3: { resolution: 'printer', imageQuality: 300 },
  4: { resolution: 'ebook', imageQuality: 150 },
  5: { resolution: 'screen', imageQuality: 72 },
};

@Injectable()
export class PrintPdfService implements IPrintService {
  private readonly logger = new Logger(PrintPdfService.name);

  constructor(private readonly pagedjsService: PagedJsService) {}

  public async print(
    options: PrintOptions,
    currentStepCallback: (step: PrintStep) => void,
  ): Promise<string> {
    const { compressionLevel } = options;

    let file = await this.pagedjsService.printPdf(
      options.input,
      this.pagedjsService.createPrinter(
        {
          additionalScripts: options.additionalScripts,
          timeout: options.timeout,
          closeAfter: true,
          disableScriptInjection: !options.injectPolyfill,
          extraHTTPHeaders: options.httpHeaders,
          extraCookies: options.cookies,
          offline: options.offline,
          // Tags would not survive the compression
          tagged: options.tagged !== false && !compressionLevel,
        },
        currentStepCallback,
      ),
      currentStepCallback,
    );

    if (compressionLevel > 0) {
      currentStepCallback(PrintStep.COMPRESSING);

      file = await compressPDF(
        Buffer.from(file),
        compressionLevels[compressionLevel] ?? compressionLevels[1],
      );

      this.logger.log('Compressed');
    }

    // The result is stored in Redis as JSON
    return Buffer.from(file).toString('base64');
  }

  public createResponse(data: any, response: Response): StreamableFile {
    response.contentType('application/pdf');

    return new StreamableFile(
      // Jobs finished by versions up to 0.6.1 contain an array of numbers
      Array.isArray(data) ? Uint8Array.from(data) : Buffer.from(data, 'base64'),
    );
  }
}
