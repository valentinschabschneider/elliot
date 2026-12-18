import { Logger } from '@nestjs/common';

import { PagedJsException } from '../pagedjs/pagedjs.exception';
import { PrintOutputType } from './print-output-type.enum';
import { PrintRunnerService } from './print-runner.service';

describe('PrintRunnerService', () => {
  const run = (print: () => Promise<string>) =>
    new PrintRunnerService({ create: () => ({ print }) } as any).run(
      'some-id',
      { outputType: PrintOutputType.PDF } as any,
      jest.fn(),
    );

  afterEach(() => jest.restoreAllMocks());

  it('logs the id and the duration', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();

    await expect(run(async () => 'data')).resolves.toEqual({
      data: 'data',
      outputType: 'pdf',
    });
    expect(log).toHaveBeenLastCalledWith(
      expect.stringMatching(/^Print some-id finished after \d+ ms$/),
    );
  });

  it('logs the original stack of a failed print', async () => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const cause = new Error('Nope');
    const error = new PagedJsException(cause);

    await expect(run(() => Promise.reject(error))).rejects.toBe(error);
    expect(logError).toHaveBeenCalledWith(
      expect.stringMatching(/^Print some-id failed after \d+ ms: Nope$/),
      cause.stack,
    );
  });
});
