import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { get } from 'env-var';

import { describeBrowserError } from '../pagedjs/browser-endpoint';
import { PrinterQueueService } from '../queue/printer-queue.service';
import { HealthDto } from './health.dto';

const TIMEOUT = 3000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly printerQueueService: PrinterQueueService,
  ) {}

  async check(): Promise<HealthDto> {
    const endpoint = this.configService.get<string>('browserEndpoint');

    const [browser, redis] = await Promise.all([
      endpoint && this.isUp(() => this.checkBrowser(endpoint)),
      get('REDIS_URL').asString() &&
        this.isUp(() => this.printerQueueService.ping()),
    ]);

    return {
      status: browser === 'down' || redis === 'down' ? 'error' : 'ok',
      ...(browser && { browser }),
      ...(redis && { redis }),
    };
  }

  private async isUp(check: () => Promise<void>): Promise<'up' | 'down'> {
    let timer: NodeJS.Timeout;

    try {
      await Promise.race([
        check(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`No answer within ${TIMEOUT} ms`)),
            TIMEOUT,
          );
        }),
      ]);

      return 'up';
    } catch (error) {
      // Only in the log, because everybody can see the result
      this.logger.error(error.message);

      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }

  /** Does not open a session, so it works while all of them are in use. */
  private async checkBrowser(endpoint: string): Promise<void> {
    try {
      const url = new URL('/json/version', endpoint.replace(/^ws/, 'http'));

      url.search = new URL(endpoint).search;

      const response = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT),
      });

      await response.body?.cancel();

      // Other browser services may not have this path, but they are there
      if (!response.ok && response.status !== 404) {
        throw new Error(`Unexpected server response: ${response.status}`);
      }
    } catch (error) {
      throw new Error(
        describeBrowserError(endpoint, error.cause?.message ?? error.message),
      );
    }
  }
}
