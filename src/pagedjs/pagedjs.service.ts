import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Printer, PrinterOptions, RenderInput } from 'pagedjs-cli';
import { FrameAddScriptTagOptions, FrameAddStyleTagOptions } from 'puppeteer';

import { describeBrowserError } from './browser-endpoint';
import { LocalBrowserService } from './local-browser.service';
import { PagedJsException } from './pagedjs.exception';
import { PrintStep } from './print-step.enum';

function toPuppeteerCookie(cookieObj: any): Record<string, any> {
  const cookie: Record<string, any> = {
    name: cookieObj.name,
    value: cookieObj.value,
  };

  if (cookieObj.url) cookie.url = cookieObj.url;
  if (cookieObj.domain) cookie.domain = cookieObj.domain;
  if (cookieObj.path) cookie.path = cookieObj.path;
  if (cookieObj.secure !== undefined) cookie.secure = cookieObj.secure;
  if (cookieObj.httpOnly !== undefined) cookie.httpOnly = cookieObj.httpOnly;
  if (cookieObj.sameSite) cookie.sameSite = cookieObj.sameSite;
  if (cookieObj.expires instanceof Date)
    cookie.expires = Math.floor(cookieObj.expires.getTime() / 1000);
  else if (typeof cookieObj.expires === 'number')
    cookie.expires = cookieObj.expires;

  return cookie;
}

async function openBrowser(
  printer: Printer,
  localBrowser: LocalBrowserService,
  signal: AbortSignal,
): Promise<void> {
  // For debugging, every print opens a window that stays open
  if (!printer.browserWSEndpoint && !printer.debug) {
    printer.browser = await localBrowser.open(signal);
    return;
  }

  try {
    await printer.setup();
  } catch (error) {
    // Without the original error, it contains the request with the token
    throw new Error(
      describeBrowserError(printer.browserWSEndpoint, error.message),
    );
  }
}

/**
 * Runs the whole print under one time limit. The timeout of the printer only
 * applies to single browser operations, not to scripts inside of the document.
 * The browser is always closed afterwards, which also stops a hanging document.
 */
async function runPrint<T>(
  printer: Printer,
  localBrowser: LocalBrowserService,
  print: () => Promise<T>,
): Promise<T> {
  const abort = new AbortController();
  let timer: NodeJS.Timeout;

  const limit = new Promise<never>((_, reject) => {
    if (printer.timeout > 0) {
      timer = setTimeout(
        () =>
          reject(new Error(`Printing took longer than ${printer.timeout} ms`)),
        printer.timeout,
      );
    }
  });

  try {
    return await Promise.race([
      openBrowser(printer, localBrowser, abort.signal).then(print),
      limit,
    ]);
  } finally {
    clearTimeout(timer);
    // If it still waits for the local browser, there is nothing to close yet
    abort.abort(new Error('The print was stopped'));

    if (!printer.debug) void printer.close();
  }
}

@Injectable()
export class PagedJsService {
  private readonly logger = new Logger(PagedJsService.name);

  constructor(
    private readonly configService: ConfigService,
    @Inject('PRINTER') private readonly CPrinter: typeof Printer,
    private readonly localBrowser: LocalBrowserService,
  ) {}

  public createPrinter(
    printerOptions: PrinterOptions,
    currentStepCallback: (step: PrintStep) => void,
  ): Printer {
    // TODO: move to function
    printerOptions.browserEndpoint =
      printerOptions.browserEndpoint ??
      this.configService.get<string>('browserEndpoint');

    const timeout = Math.min(
      ...[
        printerOptions.timeout,
        this.configService.get<number>('maxTimeout'),
      ].filter(Number.isFinite),
    );

    printerOptions.timeout = timeout !== Infinity ? timeout : undefined;

    printerOptions.debug =
      printerOptions.debug ?? this.configService.get('debug');

    printerOptions.additionalScripts = [
      ...(printerOptions.additionalScripts ?? []),
      ...this.configService.get<string[]>('additionalScripts'),
    ];

    if (printerOptions.additionalScripts.length > 0) {
      this.logger.log(
        'Will inject additional scripts: ' +
          JSON.stringify(printerOptions.additionalScripts),
      );
    }

    printerOptions.extraHTTPHeaders = {
      ...(this.configService.get('httpHeaders') || {}),
      ...(printerOptions.extraHTTPHeaders || {}),
    };

    if (Object.keys(printerOptions.extraHTTPHeaders).length > 0) {
      this.logger.log(
        'Will add http headers: ' +
          Object.keys(printerOptions.extraHTTPHeaders).join(', '),
      );
    }

    printerOptions.extraCookies =
      printerOptions.extraCookies.map(toPuppeteerCookie);

    const printer = new this.CPrinter(printerOptions);

    printer.on('page', (page) => {
      if (page.position === 0) {
        this.logger.log('Loaded');
      }

      this.logger.debug(`Rendering page ${page.position + 1}`);

      currentStepCallback(PrintStep.RENDERING);
    });

    printer.on('rendered', (msg) => {
      this.logger.log(msg);
      this.logger.log('Generating');

      currentStepCallback(PrintStep.GENERATING);
    });

    printer.on('postprocessing', () => {
      this.logger.log('Generated');
      this.logger.log('Processing');

      currentStepCallback(PrintStep.POST_PROCESSING);
    });

    return printer;
  }

  public async printPdf(
    input: RenderInput,
    printer: Printer,
    currentStepCallback: (step: PrintStep) => void,
  ): Promise<Uint8Array> {
    this.logger.log(`Generate pdf from ${input.url ?? 'html'}`);

    currentStepCallback(PrintStep.LOADING);

    try {
      const file = await runPrint<Uint8Array>(printer, this.localBrowser, () =>
        printer.pdf(input, {
          outlineTags: ['h1', 'h2', 'h3'], // TODO: research meaning and make configurable
          width: undefined,
          height: undefined,
          orientation: undefined,
        }),
      );

      this.logger.log('Processed');

      return file;
    } catch (error) {
      throw new PagedJsException(error);
    }
  }

  public async generateHTML(
    input: RenderInput,
    printer: Printer,
    currentStepCallback: (step: PrintStep) => void,
    additionalStylesAfter: FrameAddStyleTagOptions[] = [],
    additionalScriptsAfter: FrameAddScriptTagOptions[] = [],
  ): Promise<string> {
    this.logger.log(`Generate html from ${input.url ?? 'html'}`);

    currentStepCallback(PrintStep.LOADING);

    try {
      const html = await runPrint(printer, this.localBrowser, async () => {
        const page = await printer.preview(input);

        this.logger.log('Generated');
        this.logger.log('Processing');

        currentStepCallback(PrintStep.POST_PROCESSING);

        // remove the scripts so that it doesn't get executed again on the client
        await page.evaluate(() => {
          document
            .querySelectorAll('script:not([keep])')
            .forEach((script) => script.remove());
        });

        for (const style of additionalStylesAfter) {
          await page.addStyleTag(style);
        }

        for (const script of additionalScriptsAfter) {
          await page.addScriptTag(script);
        }

        return page.content();
      });

      this.logger.log('Processed');

      return html;
    } catch (error) {
      throw new PagedJsException(error);
    }
  }
}
