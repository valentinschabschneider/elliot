import { EventEmitter } from 'node:events';

import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { LocalBrowserService } from './local-browser.service';

class FakeBrowser extends EventEmitter {
  closeContext = jest.fn(async () => undefined);
  createBrowserContext = jest.fn(async () => ({
    newPage: jest.fn(),
    close: this.closeContext,
  }));
  version = async () => 'Chrome/1';
  close = jest.fn(async () => undefined);
  process = () => null;
}

describe('LocalBrowserService', () => {
  let browsers: FakeBrowser[];
  let launch: jest.Mock;

  const create = (config: Record<string, unknown> = {}) =>
    new LocalBrowserService(
      new ConfigService({
        browserConcurrency: 2,
        chromiumSandbox: true,
        ...config,
      }),
      launch,
    );
  const signal = () => new AbortController().signal;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    browsers = [];
    launch = jest.fn(async () => {
      browsers.push(new FakeBrowser());

      return browsers.at(-1);
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('uses one browser with a context for every print', async () => {
    const service = create();

    await Promise.all([service.open(signal()), service.open(signal())]);

    expect(browsers).toHaveLength(1);
    expect(browsers[0].createBrowserContext).toHaveBeenCalledTimes(2);
  });

  it('only opens as many contexts as allowed', async () => {
    const service = create();
    const first = await service.open(signal());

    await service.open(signal());

    const opened = jest.fn();
    const third = service.open(signal()).then(opened);

    await new Promise((resolve) => setImmediate(resolve));
    expect(opened).not.toHaveBeenCalled();

    // Closing twice must not free two places
    await Promise.all([first.close(), first.close()]);
    await third;
    expect(opened).toHaveBeenCalled();

    const abort = new AbortController();
    const fourth = service.open(abort.signal);

    abort.abort(new Error('Stopped'));
    await expect(fourth).rejects.toThrow('Stopped');
  });

  it('replaces the browser after many prints, but lets it finish', async () => {
    const service = create();
    const long = await service.open(signal());

    for (let i = 0; i < 99; i++) {
      await (await service.open(signal())).close();
    }
    await service.open(signal());

    expect(browsers).toHaveLength(2);
    expect(browsers[0].close).not.toHaveBeenCalled();

    await long.close();
    expect(browsers[0].close).toHaveBeenCalled();
    expect(browsers[1].close).not.toHaveBeenCalled();
  });

  it('starts a new browser after a crash', async () => {
    const service = create();

    await service.open(signal());
    browsers[0].emit('disconnected');
    await service.open(signal());

    expect(browsers).toHaveLength(2);
  });

  it('tries it again if the browser could not be started', async () => {
    const service = create({ browserConcurrency: 1 });

    launch.mockRejectedValueOnce(new Error('Target closed'));

    await expect(service.open(signal())).rejects.toThrow('Target closed');
    await expect(service.open(signal())).resolves.toBeDefined();
  });

  it('explains the sandbox, unless Chromium is missing', async () => {
    const { platform } = process;

    Object.defineProperty(process, 'platform', { value: 'linux' });
    launch
      .mockRejectedValueOnce(new Error('Target closed'))
      .mockRejectedValueOnce(new Error('Could not find Chrome'));

    await expect(create().ping()).rejects.toThrow('--cap-add=SYS_ADMIN');
    await expect(create().ping()).rejects.toThrow('BROWSERLESS_ENDPOINT');

    Object.defineProperty(process, 'platform', { value: platform });
  });

  it('only turns off the sandbox when asked to', async () => {
    await create().ping();
    await create({ chromiumSandbox: false }).ping();

    expect(launch.mock.calls[0][0].args).not.toContain('--no-sandbox');
    expect(launch.mock.calls[1][0].args).toContain('--no-sandbox');
  });
});
