import { ConfigService } from '@nestjs/config';

import { PrintOutputType } from '../whatever/print-output-type.enum';
import { PrintOptionsService } from './print-options.service';

const html = '<p>Hi</p>';

function create(dto: object, body: unknown = html, compressionLevel = 0) {
  return new PrintOptionsService(
    new ConfigService({ compressionLevel }),
  ).create(
    {
      outputType: PrintOutputType.PDF,
      injectPolyfill: true,
      offline: false,
      compressionLevel: 0,
      ...dto,
    },
    body,
  );
}

describe('PrintOptionsService', () => {
  it('needs either a url or html', () => {
    const url = 'http://example.com';

    expect(create({ url }, {}).input).toEqual({ url });
    expect(create({}).input).toEqual({ html });
    expect(() => create({}, {})).toThrow('either url or html');
    expect(() => create({ url })).toThrow('both url and html');
  });

  it('uses the configured compression level', () => {
    expect(create({}, html, 4).compressionLevel).toBe(4);
    expect(create({ compressionLevel: 2 }, html, 4).compressionLevel).toBe(2);
  });

  it('refuses to compress a tagged PDF', () => {
    expect(create({ tagged: true }).tagged).toBe(true);
    expect(() => create({ tagged: true, compressionLevel: 1 })).toThrow(
      'compression removes the tags',
    );
    expect(() => create({ tagged: true }, html, 1)).toThrow(
      'compression removes the tags',
    );
    expect(create({ compressionLevel: 1 }).tagged).toBeUndefined();
  });
});
