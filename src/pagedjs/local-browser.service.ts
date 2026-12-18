import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Browser, BrowserContext, LaunchOptions, Page } from 'puppeteer';

export const LAUNCH_BROWSER = 'LAUNCH_BROWSER';

export type LaunchBrowser = (options: LaunchOptions) => Promise<Browser>;

/** What a print needs of a browser. */
export interface PrintBrowser {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}

interface RunningBrowser {
  browser: Browser;
  /** How many prints it was used for */
  prints: number;
  /** How many of them are still running */
  active: number;
  /** Gets no new prints and is closed after the last one */
  retired: boolean;
}

const PRINTS_PER_BROWSER = 100;
const CLOSE_TIMEOUT = 5000;

function isMissing(error: Error): boolean {
  return /could not find|ENOENT|not found/i.test(error.message);
}

/** Resolves to false if it takes too long or fails. */
async function settlesInTime(promise: Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout;

  const limit = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), CLOSE_TIMEOUT);
  });

  try {
    return await Promise.race([
      promise.then(
        () => true,
        () => false,
      ),
      limit,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Keeps one Chromium running that is used if Browserless is not configured.
 * Every print gets its own context, so cookies and storage are not shared.
 */
@Injectable()
export class LocalBrowserService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(LocalBrowserService.name);
  private readonly browsers = new Set<RunningBrowser>();
  private readonly waiting: (() => void)[] = [];
  private current?: Promise<RunningBrowser>;
  private freeSlots: number;
  private stopped = false;

  constructor(
    private readonly configService: ConfigService,
    @Inject(LAUNCH_BROWSER) private readonly launchBrowser: LaunchBrowser,
  ) {
    this.freeSlots = this.configService.get<number>('browserConcurrency');
  }

  /** Starts the browser early, so that problems are visible right away. */
  onApplicationBootstrap(): void {
    if (this.configService.get('browserEndpoint')) return;

    this.getBrowser().catch((error) => this.logger.error(error.message));
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;

    await this.current?.catch(() => undefined);

    // Docker waits 10 seconds, running prints can use a part of it
    for (let i = 0; i < 50 && this.isPrinting(); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    await Promise.all([...this.browsers].map((running) => this.stop(running)));
  }

  /** Fails if the browser doesn't run and can't be started. */
  async ping(): Promise<void> {
    await (await this.getBrowser()).browser.version();
  }

  /** Waits until a print can start. The signal gives up the place in the queue. */
  async open(signal: AbortSignal): Promise<PrintBrowser> {
    await this.takeSlot(signal);

    let running: RunningBrowser | undefined;

    try {
      running = await this.getBrowser();
      running.active++;
      running.prints++;

      if (running.prints >= PRINTS_PER_BROWSER) this.retire(running);

      const context = await running.browser.createBrowserContext({
        downloadBehavior: { policy: 'deny' },
      });

      if (signal.aborted) {
        await this.closeContext(running, context);
        signal.throwIfAborted();
      }

      let closing: Promise<void> | undefined;

      return {
        newPage: () => context.newPage(),
        close: () =>
          (closing ??= this.closeContext(running, context).finally(() =>
            this.release(running),
          )),
      };
    } catch (error) {
      this.release(running);

      throw error;
    }
  }

  private isPrinting(): boolean {
    return [...this.browsers].some(({ active }) => active > 0);
  }

  private async closeContext(
    running: RunningBrowser,
    context: BrowserContext,
  ): Promise<void> {
    if (await settlesInTime(context.close())) return;

    // Something hangs, the next prints should not be affected by it
    this.retire(running);
  }

  private async takeSlot(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();

    if (this.freeSlots > 0) {
      this.freeSlots--;
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const start = () => {
        signal.removeEventListener('abort', giveUp);
        resolve();
      };
      const giveUp = () => {
        this.waiting.splice(this.waiting.indexOf(start), 1);
        reject(signal.reason);
      };

      this.waiting.push(start);
      signal.addEventListener('abort', giveUp, { once: true });
    });
  }

  private release(running: RunningBrowser | undefined): void {
    if (running) {
      running.active--;

      if (running.retired && running.active === 0) void this.stop(running);
    }

    const next = this.waiting.shift();

    // The next one takes over the slot
    if (next) next();
    else this.freeSlots++;
  }

  private getBrowser(): Promise<RunningBrowser> {
    if (this.stopped) return Promise.reject(new Error('Elliot is stopping'));

    if (!this.current) {
      const starting = this.start();

      this.current = starting;
      // The next print tries it again
      starting.catch(() => {
        if (this.current === starting) this.current = undefined;
      });
    }

    return this.current;
  }

  private async start(): Promise<RunningBrowser> {
    const sandbox = this.configService.get<boolean>('chromiumSandbox');

    let browser: Browser;

    try {
      browser = await this.launchBrowser({
        // Nothing else can connect to it, and it ends together with Elliot
        pipe: true,
        // Nest closes it
        handleSIGINT: false,
        handleSIGTERM: false,
        handleSIGHUP: false,
        args: [
          ...(sandbox ? [] : ['--no-sandbox']),
          // Docker only has 64 MB of it
          ...(process.platform === 'linux' ? ['--disable-dev-shm-usage'] : []),
        ],
      });
    } catch (error) {
      throw new Error(
        // Chromium just ends without a reason if its sandbox is not possible
        sandbox && process.platform === 'linux' && !isMissing(error)
          ? `Could not start Chromium, probably because its sandbox is not allowed. Add --cap-add=SYS_ADMIN to docker run, or set CHROMIUM_SANDBOX=false if you only print documents that you trust: ${error.message}`
          : `Could not start Chromium, set BROWSERLESS_ENDPOINT to use Browserless: ${error.message}`,
        { cause: error },
      );
    }

    const running = { browser, prints: 0, active: 0, retired: false };

    this.browsers.add(running);
    browser.once('disconnected', () => {
      if (!running.retired) this.logger.warn('Chromium stopped unexpectedly');

      this.retire(running);
      this.browsers.delete(running);
    });
    this.logger.log(`Started ${await browser.version()}`);

    return running;
  }

  private retire(running: RunningBrowser): void {
    if (running.retired) return;

    running.retired = true;
    this.current = undefined;

    if (running.active === 0) void this.stop(running);
  }

  private async stop(running: RunningBrowser): Promise<void> {
    running.retired = true;

    if (!(await settlesInTime(running.browser.close()))) {
      running.browser.process()?.kill('SIGKILL');
    }

    this.browsers.delete(running);
  }
}
