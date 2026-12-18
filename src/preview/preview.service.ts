import { readFileSync } from 'fs';
import { join } from 'path';

import { Injectable, Logger } from '@nestjs/common';
import {
  FrameAddScriptTagOptions,
  FrameAddStyleTagOptions,
} from 'puppeteer-core';

@Injectable()
export class PreviewService {
  private readonly logger = new Logger(PreviewService.name);

  constructor() {}

  public getStyles(): FrameAddStyleTagOptions[] {
    return [
      {
        content: readFileSync(
          require.resolve('toastify-js/src/toastify.css'),
          'utf8',
        ),
      },
    ];
  }

  public getScripts(): FrameAddScriptTagOptions[] {
    return [
      {
        content: readFileSync(require.resolve('toastify-js'), 'utf8'),
      },
      {
        content: readFileSync(join(__dirname, 'browser-warning.js'), 'utf8'),
      },
    ];
  }
}
