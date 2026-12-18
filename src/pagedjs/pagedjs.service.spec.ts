import { ConfigService } from '@nestjs/config';

import { PagedJsService } from './pagedjs.service';

const input = { html: '<p>Hi</p>' };

function createPrinter(pdf: () => Promise<Uint8Array>, timeout = 50): any {
  return {
    timeout,
    debug: false,
    pdf,
    setup: jest.fn(async () => undefined),
    close: jest.fn(async () => undefined),
  };
}

describe('PagedJsService', () => {
  const service = new PagedJsService(new ConfigService(), null);

  it('returns the file and closes the browser', async () => {
    const file = new Uint8Array([1, 2]);
    const printer = createPrinter(async () => file);

    await expect(service.printPdf(input, printer, jest.fn())).resolves.toBe(
      file,
    );
    expect(printer.close).toHaveBeenCalled();
  });

  it('stops a print that never finishes', async () => {
    jest.spyOn(console, 'error').mockImplementation();
    const printer = createPrinter(() => new Promise(() => undefined));

    await expect(service.printPdf(input, printer, jest.fn())).rejects.toThrow(
      'Printing took longer than 50 ms',
    );
    expect(printer.close).toHaveBeenCalled();
  });
});
