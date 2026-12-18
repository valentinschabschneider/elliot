import { ConfigService } from '@nestjs/config';

import { PrintOutputType } from '../whatever/print-output-type.enum';
import { PrintBody, PrintFiles } from './print-body';
import { PrintOptionsService } from './print-options.service';

const html = '<p>Hi</p>';

function create(
  dto: object,
  body: PrintBody = html,
  compressionLevel = 0,
  files?: PrintFiles,
) {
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
    files,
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

  describe('with a file', () => {
    const attach = (dto: object, name = 'factur-x.xml') =>
      create(dto, { html }, 0, {
        attachment: [
          {
            originalname: name,
            mimetype: 'application/xml',
            buffer: Buffer.from('<a/>'),
          },
        ],
      });

    it('attaches it to a PDF/A-3', () => {
      const options = attach({ pdfa: '3b' }, 'data.xml');

      expect(options.input).toEqual({ html });
      expect(options.pdfa).toEqual({
        level: '3b',
        attachment: {
          name: 'data.xml',
          mimeType: 'application/xml',
          content: 'PGEvPg==',
          relationship: 'Unspecified',
        },
      });
    });

    it.each([
      ['MINIMUM', 'Data'],
      ['EN 16931', 'Alternative'],
    ])('uses the relationship of the profile %s', (profile, relationship) => {
      const dto = { pdfa: '3b', facturxProfile: profile };

      expect(attach(dto).pdfa.attachment).toMatchObject({
        mimeType: 'text/xml',
        relationship,
        facturx: { profile, version: '1.0' },
      });
      expect(
        attach({ ...dto, attachmentRelationship: 'Source' }).pdfa.attachment
          .relationship,
      ).toBe('Source');
    });

    it('refuses what would not be in the PDF', () => {
      expect(() => attach({})).toThrow('needs pdfa=3b');
      expect(() => attach({ pdfa: '2b' })).toThrow('needs pdfa=3b');
      expect(() =>
        attach({ pdfa: '3b', facturxProfile: 'BASIC' }, 'invoice.xml'),
      ).toThrow('has to be called factur-x.xml');
      expect(() => create({ pdfa: '3b', facturxProfile: 'BASIC' })).toThrow(
        'attachment is missing',
      );
      expect(() =>
        create({ pdfa: '3b' }, { html, attachment: '<a/>' }),
      ).toThrow('has to be a file');
    });
  });

  it('refuses a PDF/A that is tagged or not a PDF', () => {
    expect(create({ pdfa: '2b' }).pdfa).toEqual({ level: '2b' });
    expect(() => create({ pdfa: '2b', tagged: true })).toThrow(
      'removes the tags',
    );
    expect(() =>
      create({ pdfa: '2b', outputType: PrintOutputType.HTML }),
    ).toThrow('Only a PDF');
  });
});
