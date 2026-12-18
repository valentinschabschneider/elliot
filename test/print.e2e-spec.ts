import { execFile, execFileSync } from 'child_process';
import { readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';

import { Elliot, PageServer, redisDatabase } from './elliot';

const pagedJsSource = readFileSync(
  join(__dirname, '../node_modules/pagedjs-cli/dist/browser.js'),
  'utf8',
);
const pagedJs = `<script>${pagedJsSource.replace(
  /<\/script/gi,
  '<\\/script',
)}</script>`;

// The way apps load their scripts, after the load event of the page
const latePagedJs = `<script>
  addEventListener('load', () => setTimeout(() => {
    document.head.append(
      Object.assign(document.createElement('script'), { src: '/paged.js' }),
    );
  }, 500));
</script>`;

// Counts how often the hooks run and if `after` runs before the pagination
const hooks = `<script>
  const data = document.documentElement.dataset;
  const count = (name) => (data[name] = Number(data[name] ?? 0) + 1);
  window.PagedConfig = {
    before: async () => count('before'),
    after: () => {
      count('after');
      if (!document.querySelector('.pagedjs_page')) count('early');
    },
  };
</script>`;

const createHtml = (head = '', end = '') => `<!doctype html>
<html lang="en">
  <head>
    <title>Invoice</title>
    <style>.break { break-after: page }</style>
    ${head}
  </head>
  <body>
    <h1>First page</h1><p class="break">Text</p>
    <h1>Second page</h1><p class="break">Text</p>
    <h1>Third page</h1>
    ${end}
  </body>
</html>`;

async function readPdf(response: Response): Promise<string[]> {
  return (await inspectPdf(response)).pages;
}

interface Pdf {
  pages: string[];
  tags: string[];
  title: string;
  lang: string;
  attachments: { name: string; content: string }[];
}

async function inspectPdf(response: Response): Promise<Pdf> {
  const body = Buffer.from(await response.arrayBuffer());

  if (response.status !== 201) throw new Error(body.toString());

  return JSON.parse(
    execFileSync(process.execPath, [join(__dirname, 'read-pdf.mjs')], {
      input: body,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    }),
  );
}

/** Returns the answer of veraPDF, which starts with PASS or FAIL. */
async function validatePdfa(response: Response, level: string) {
  const path = join(tmpdir(), `elliot-${process.pid}-${Date.now()}.pdf`);
  const [command, ...args] = process.env.VERAPDF.split(' ');

  writeFileSync(path, Buffer.from(await response.arrayBuffer()));

  try {
    // Takes some seconds. If it blocked the tests, they would not notice that
    // Elliot closes the unused connection, and the next request would fail.
    const { stdout } = await promisify(execFile)(command, [
      ...args,
      ...['-f', level, '--format', 'text', '-v', path],
    ]);

    return stdout;
  } catch (error) {
    // It also fails if the PDF is not valid
    return error.stdout || `${error}`;
  } finally {
    rmSync(path);
  }
}

async function expectInvoicePdf(response: Response): Promise<void> {
  expect(await readPdf(response)).toEqual([
    'First pageText',
    'Second pageText',
    'Third page',
  ]);
}

describe('Printing', () => {
  const server = new PageServer({
    '/page': createHtml(),
    '/page-with-pagedjs': createHtml(hooks + pagedJs),
    '/page-with-late-pagedjs': createHtml(latePagedJs),
    // Like the session replay of Sentry, with Puppeteer 20 this never ended
    '/page-with-worker': createHtml(`<script>
      new Worker(URL.createObjectURL(new Blob(['postMessage(1)'])));
    </script>`),
    '/paged.js': pagedJsSource,
    '/invoices/1': createHtml('<script src="/data.js"></script>'),
    '/configured.js': `document.documentElement.dataset.configured = 'yes'`,
  });
  const elliot = new Elliot();
  let elliotWithScript: Elliot;

  beforeAll(async () => {
    await server.start();
    elliotWithScript = new Elliot({
      ADDITIONAL_SCRIPTS: JSON.stringify([`${server.localUrl}/configured.js`]),
      REDIS_URL: redisDatabase(1),
    });
    await Promise.all([elliot.start(), elliotWithScript.start()]);
  });

  afterAll(() => {
    elliot.stop();
    elliotWithScript?.stop();
    server.stop();
  });

  describe('PDF', () => {
    it('prints a url', async () => {
      await expectInvoicePdf(
        await elliot.print({
          outputType: 'pdf',
          url: `${server.browserUrl}/page`,
        }),
      );
    });

    it('prints html', async () => {
      await expectInvoicePdf(
        await elliot.print({ outputType: 'pdf' }, createHtml()),
      );
    });

    it('prints html with its own Paged.js', async () => {
      await expectInvoicePdf(
        await elliot.print(
          { outputType: 'pdf', injectPolyfill: 'false' },
          createHtml(pagedJs),
        ),
      );
    });

    // With different heights, the end of the page is at a different place in the row
    it.each([5, 6, 8, 10])(
      'prints every row of a table with a padding of %i px',
      async (padding) => {
        const rows = Array.from({ length: 60 }, (_, i) => `row-${i + 1};`);
        const response = await elliot.print(
          { outputType: 'pdf' },
          `<!doctype html>
          <style>
            @page { size: A4; margin: 20mm }
            /* This syntax made Paged.js fail */
            @media (width >= 40rem) { table { color: red } }
            * { margin: 0; padding: 0 }
            table { border-collapse: collapse }
            td { font: 14px/20px sans-serif; padding: ${padding}px 0 }
          </style>
          <table><tbody>
            ${rows.map((row) => `<tr><td>${row}</td></tr>`).join('')}
          </tbody></table>`,
        );

        expect((await readPdf(response)).join('')).toBe(rows.join(''));
      },
    );

    it('waits for a page that loads Paged.js late', async () => {
      await expectInvoicePdf(
        await elliot.print({
          outputType: 'pdf',
          injectPolyfill: 'false',
          url: `${server.browserUrl}/page-with-late-pagedjs`,
        }),
      );
    });

    it('prints a page with a web worker', async () => {
      await expectInvoicePdf(
        await elliot.print({
          outputType: 'pdf',
          url: `${server.browserUrl}/page-with-worker`,
        }),
      );
    });

    it.each(['file:///etc/hostname', '/etc/hostname'])(
      'refuses the file %s',
      async (url) => {
        for (const path of ['/print/now', '/print/soon']) {
          const response = await elliot.request('POST', path, {
            outputType: 'pdf',
            url,
          });

          expect(response.status).toBe(400);
          expect((await response.json()).message).toEqual([
            'url can only contain http and https urls',
          ]);
        }
      },
    );

    it('says when Paged.js is missing', async () => {
      const response = await elliot.print(
        { outputType: 'pdf', injectPolyfill: 'false', timeout: '2000' },
        createHtml(),
      );

      expect(await response.text()).toContain('did not load Paged.js');
    });

    it('prints 2 MB of html and refuses more than the limit', async () => {
      const comment = (size: number) => `<!--${'x'.repeat(size)}-->`;

      await expectInvoicePdf(
        await elliot.print({ outputType: 'pdf' }, createHtml(comment(2e6))),
      );

      const response = await elliot.print(
        { outputType: 'pdf' },
        createHtml(comment(11e6)),
      );

      expect(response.status).toBe(413);
    });
  });

  describe('tags', () => {
    const html = `<!doctype html>
      <html lang="en">
        <style>
          @page { size: A5; margin: 20mm; @top-center { content: 'Header' } }
          tr { height: 40px }
        </style>
        <h1>Title</h1>
        <img alt="Logo" src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=">
        <table>
          <thead><tr><th>Name</th></tr></thead>
          <tbody>${'<tr><td>Row</td></tr>'.repeat(20)}</tbody>
        </table>
      </html>`;
    const print = async (query: Record<string, string>) =>
      inspectPdf(await elliot.print({ outputType: 'pdf', ...query }, html));

    it('are added to every page', async () => {
      const { pages, tags } = await print({});
      const count = (name: string) => tags.filter((tag) => tag === name).length;

      expect(pages.length).toBeGreaterThan(1);
      expect(pages.every((page) => page.includes('Header'))).toBe(true);
      expect(count('H1')).toBe(1);
      expect(count('Figure: Logo')).toBe(1);
      expect(count('Table')).toBe(pages.length);
      expect(count('TH')).toBe(1);
      expect(count('TD')).toBe(20);
    });

    it('can be turned off', async () => {
      expect((await print({ tagged: 'false' })).tags).toEqual([]);
    });

    it('can not be combined with the compression', async () => {
      const response = await elliot.print(
        { outputType: 'pdf', tagged: 'true', compressionLevel: '1' },
        html,
      );

      expect(response.status).toBe(400);
      expect((await response.json()).message).toContain('removes the tags');
    });
  });

  // Also needs Ghostscript
  (process.env.VERAPDF ? describe : describe.skip)('PDF/A', () => {
    const html = `<!doctype html>
      <html lang="de">
        <title>Rechnung & Gutschrift für <Käufer></title>
        <meta name="author" content="Müller">
        <style>h1 { color: rgb(200 0 0 / 50%) }</style>
        <h1>Rechnung</h1>
        <a href="https://example.com">Link</a>
        <img src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=">
      </html>`;
    const xml = '<?xml version="1.0"?><Rechnung>Käufer</Rechnung>';
    const createForm = (name: string) => {
      const form = new FormData();

      form.append('html', html);
      form.append('attachment', new Blob([xml], { type: 'text/xml' }), name);

      return form;
    };

    it.each([
      ['2b', '0'],
      ['3b', '0'],
      ['3b', '5'],
    ])('%s is valid with compression level %s', async (pdfa, level) => {
      const response = await elliot.print(
        { outputType: 'pdf', pdfa, compressionLevel: level },
        html,
      );

      expect(await validatePdfa(response.clone(), pdfa)).toMatch(/^PASS/);
      expect(await inspectPdf(response)).toMatchObject({
        title: 'Rechnung & Gutschrift für <Käufer>',
        lang: 'de',
        attachments: [],
      });
    });

    it.each(['/print/now', '/print/soon'])(
      'contains the invoice from %s',
      async (path) => {
        let response = await elliot.request(
          'POST',
          path,
          { outputType: 'pdf', pdfa: '3b', facturxProfile: 'EN 16931' },
          createForm('factur-x.xml'),
        );

        if (path === '/print/soon') {
          const job = `${path}/jobs/${(await response.json()).id}`;

          await (await elliot.request('GET', `${job}/listen`)).text();
          response = new Response(
            await (await elliot.request('GET', `${job}/collect`)).arrayBuffer(),
            { status: 201 },
          );
        }

        const source = Buffer.from(
          await response.clone().arrayBuffer(),
        ).toString();

        expect(source).toContain(
          '<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>',
        );
        expect(source).toContain(
          '<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>',
        );
        expect(await validatePdfa(response.clone(), '3b')).toMatch(/^PASS/);
        expect((await inspectPdf(response)).attachments).toEqual([
          { name: 'factur-x.xml', content: xml },
        ]);
      },
    );

    it('contains any other file', async () => {
      const response = await elliot.print(
        { outputType: 'pdf', pdfa: '3b', attachmentRelationship: 'Source' },
        createForm('Einkäufe.xml'),
      );

      expect(await validatePdfa(response.clone(), '3b')).toMatch(/^PASS/);
      expect((await inspectPdf(response)).attachments).toEqual([
        { name: 'Einkäufe.xml', content: xml },
      ]);
    });
  });

  it('refuses files that are too large or have an unknown name', async () => {
    const send = async (name: string, size: number) => {
      const form = new FormData();

      form.append('html', createHtml());
      form.append(name, new Blob(['x'.repeat(size)]), 'a.txt');

      return (await elliot.print({ outputType: 'pdf', pdfa: '3b' }, form))
        .status;
    };

    expect(await send('attachment', 11e6)).toBe(413);
    expect(await send('other', 1)).toBe(400);
  });

  describe('hooks', () => {
    it.each([
      ['html', 'injected', { injectPolyfill: 'true' }, hooks],
      ['html', 'own', { injectPolyfill: 'false' }, hooks + pagedJs],
      ['url', 'own', { injectPolyfill: 'false' }, undefined],
    ])('run once for %s with %s Paged.js', async (_, __, query, head) => {
      const response = await elliot.print(
        {
          outputType: 'html',
          ...query,
          ...(!head && { url: `${server.browserUrl}/page-with-pagedjs` }),
        },
        head && createHtml(head),
      );
      const html = await response.text();

      expect(html).toContain('data-before="1"');
      expect(html).toContain('data-after="1"');
      expect(html).not.toContain('data-early');
    });

    it('can not exceed the timeout', async () => {
      const response = await elliot.print(
        { outputType: 'pdf', timeout: '1500' },
        createHtml(
          '<script>PagedConfig = { before: () => new Promise(() => {}) }</script>',
        ),
      );

      expect(response.status).toBe(500);
      expect(await response.text()).toContain('longer than 1500 ms');
    });
  });

  describe('HTML output', () => {
    it('only keeps marked scripts', async () => {
      const response = await elliot.print(
        { outputType: 'html', injectPolyfill: 'false' },
        createHtml(
          '<script keep>window.kept = 1</script>',
          `${pagedJs}<script>window.dropped = 1</script>`,
        ),
      );
      // Paged.js keeps the original content in a template, which is never run
      const html = (await response.text()).replace(
        /<template[^]*?<\/template>/g,
        '',
      );

      expect(html).toContain('window.kept');
      expect(html).not.toContain('window.dropped');
      expect(html).not.toContain('PagedPolyfill');
      expect(html).not.toContain('cdnjs');
    });
  });

  describe('cookies', () => {
    const print = (cookie: string, html?: string) =>
      elliot.print(
        {
          outputType: 'pdf',
          cookie,
          ...(!html && { url: `${server.browserUrl}/invoices/1` }),
        },
        html,
      );

    it.each([
      ['without a domain', ''],
      ['with a domain', '; Domain=host'],
    ])('%s are sent to the page', async (_, attribute) => {
      const value = `abc${attribute.length}`;
      const host = new URL(server.browserUrl).hostname;

      await expectInvoicePdf(
        await print(
          `session=${value}; Path=/${attribute.replace('=host', `=${host}`)}`,
        ),
      );

      for (const path of ['/invoices/1', '/data.js']) {
        expect(
          server
            .requestsTo(path)
            .some(({ request }) =>
              request.headers.cookie?.includes(`session=${value}`),
            ),
        ).toBe(true);
      }
    });

    it('need a domain for html', async () => {
      const response = await print('session=abc', createHtml());

      expect(response.status).toBe(400);
      expect((await response.json()).message).toContain('"session"');
    });
  });

  describe('offline', () => {
    const loading = (path: string) =>
      createHtml('', `<img src="${server.browserUrl}${path}">`);

    it('loads nothing from the network', async () => {
      await elliot.print({ outputType: 'pdf' }, loading('/online.png'));
      expect(server.requestsTo('/online.png')).not.toHaveLength(0);

      await expectInvoicePdf(
        await elliot.print(
          { outputType: 'pdf', offline: 'true' },
          loading('/offline.png'),
        ),
      );
      expect(server.requestsTo('/offline.png')).toHaveLength(0);
    });

    it('still includes configured scripts and the html preview', async () => {
      const response = await elliotWithScript.print(
        { outputType: 'html', offline: 'true' },
        createHtml(),
      );
      const html = await response.text();

      expect(html).toContain('data-configured="yes"');
      expect(html).toContain('Toastify');
    });

    it.each([
      ['a url', { url: 'http://example.com' }, undefined],
      [
        'additional scripts',
        { additionalScript: 'http://example.com/a.js' },
        createHtml(),
      ],
    ])('refuses %s', async (_, query, html) => {
      const response = await elliot.print(
        { outputType: 'pdf', offline: 'true', ...query } as any,
        html,
      );

      expect(response.status).toBe(400);
    });
  });

  describe('without Browserless', () => {
    const broken = new Elliot({
      REDIS_URL: redisDatabase(2),
      BROWSERLESS_ENDPOINT: 'ws://127.0.0.1:9/chromium?token=secret-token',
    });

    beforeAll(() => broken.start());
    afterAll(() => broken.stop());

    it('says that it can not be reached, but not the token', async () => {
      const response = await broken.print({ outputType: 'pdf' }, createHtml());
      const { message } = await response.json();

      expect(response.status).toBe(500);
      expect(message).toContain(
        'Could not connect to Browserless at ws://127.0.0.1:9/chromium: nothing answers there',
      );
      expect(message).not.toContain('secret-token');
    });

    it('is not healthy', async () => {
      const response = await broken.request(
        'GET',
        '/health',
        {},
        undefined,
        {},
      );

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        status: 'error',
        browser: 'down',
        ...(process.env.REDIS_URL && { redis: 'up' }),
      });
      expect(broken.logs).not.toContain('secret-token');
    });
  });

  describe('logs', () => {
    const withoutRedis = new Elliot({ REDIS_URL: undefined });

    beforeAll(() => withoutRedis.start());
    afterAll(() => withoutRedis.stop());

    it.each([
      ['with', elliot],
      ['without', withoutRedis],
    ])('contain every print %s Redis', async (_, service) => {
      await expectInvoicePdf(
        await service.print({ outputType: 'pdf' }, createHtml()),
      );
      await service.print(
        { outputType: 'pdf' },
        createHtml(
          '<script>PagedConfig = { before: () => { throw new Error("Nope") } }</script>',
        ),
      );

      await service.waitForLog(/Print [\w-]{36} finished after \d+ ms/);
      await service.waitForLog(
        /Print [\w-]{36} failed after \d+ ms: Nope[^]*?\n\s+at /,
      );
    });
  });

  it('recovers from a document that never stops', async () => {
    const response = await elliot.print(
      { outputType: 'pdf', timeout: '2000' },
      createHtml('', '<script>setTimeout(() => { while (true); })</script>'),
    );

    expect(await response.text()).toContain('longer than 2000 ms');
    await expectInvoicePdf(
      await elliot.print({ outputType: 'pdf' }, createHtml()),
    );
  });

  it('does not share cookies between prints', async () => {
    const path = '/invoices/1';
    const print = (query: Record<string, string>) =>
      elliot.print({
        outputType: 'pdf',
        url: `${server.browserUrl}${path}`,
        ...query,
      });

    await expectInvoicePdf(await print({ cookie: 'leak=yes; Path=/' }));
    expect(server.requestsTo(path).at(-1).request.headers.cookie).toContain(
      'leak=yes',
    );

    await expectInvoicePdf(await print({}));
    expect(
      server.requestsTo(path).at(-1).request.headers.cookie,
    ).toBeUndefined();
  });

  it('is healthy', async () => {
    const response = await elliot.request('GET', '/health', {}, undefined, {});

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ok',
      browser: 'up',
      ...(process.env.REDIS_URL && { redis: 'up' }),
    });
  });

  it('keeps header values out of logs and callbacks', async () => {
    const { id } = await (
      await elliot.request('POST', '/print/soon', {
        outputType: 'pdf',
        url: `${server.browserUrl}/page`,
        httpHeader: 'x-session: top-secret',
        callbackUrl: `${server.localUrl}/callback`,
      })
    ).json();
    const path = `/print/soon/jobs/${id}`;

    expect(
      (await elliot.request('GET', `${path}/listen`, {}, undefined, {})).status,
    ).toBe(401);

    const events = await (await elliot.request('GET', `${path}/listen`)).text();
    expect(events).toContain('"state":"completed"');

    for (let i = 0; i < 50 && !server.requestsTo('/callback').length; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    const [callback] = server.requestsTo('/callback');
    expect(JSON.parse(callback.body)).toMatchObject({ jobId: id });
    expect(callback.request.headers).not.toHaveProperty('x-session');
    expect(
      server
        .requestsTo('/page')
        .some(({ request }) => request.headers['x-session'] === 'top-secret'),
    ).toBe(true);
    expect(elliot.logs).toContain('x-session');
    expect(elliot.logs).not.toContain('top-secret');

    await expectInvoicePdf(
      await elliot.request('GET', `${path}/collect`).then(
        async (response) =>
          new Response(await response.arrayBuffer(), {
            status: response.status === 200 ? 201 : response.status,
          }),
      ),
    );
  });
});
