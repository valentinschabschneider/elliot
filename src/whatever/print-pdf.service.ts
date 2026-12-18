import { Injectable, Logger, StreamableFile } from '@nestjs/common';
import { compress as compressPDF } from 'compress-pdf';
import { Response } from 'express';

import { PagedJsService } from '../pagedjs/pagedjs.service';
import { PrintStep } from '../pagedjs/print-step.enum';
import { convertToPdfa } from '../pdfa/convert-to-pdfa';
import { getCompression } from './compression-levels';
import { PrintOptions } from './print-options.interface';
import { IPrintService } from './print.service.interface';

@Injectable()
export class PrintPdfService implements IPrintService {
  private readonly logger = new Logger(PrintPdfService.name);

  constructor(private readonly pagedjsService: PagedJsService) {}

  public async print(
    options: PrintOptions,
    currentStepCallback: (step: PrintStep) => void,
  ): Promise<string> {
    const { pdfa } = options;
    const compression = getCompression(options.compressionLevel);

    let file: Uint8Array = await this.pagedjsService.printPdf(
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
          // Ghostscript removes them. A PDF/A still needs them here, because
          // Chrome only writes the language of the document with them.
          tagged: !!pdfa || (options.tagged !== false && !compression),
        },
        currentStepCallback,
      ),
      currentStepCallback,
    );

    if (pdfa) {
      currentStepCallback(PrintStep.CONVERTING);

      file = await convertToPdfa(file, pdfa, compression);

      this.logger.log(`Converted to PDF/A-${pdfa.level}`);
    } else if (compression) {
      currentStepCallback(PrintStep.COMPRESSING);

      file = await compressPDF(Buffer.from(file), compression);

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
