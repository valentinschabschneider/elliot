import assert from 'node:assert/strict';
import { afterEach, beforeEach, it } from 'node:test';

import {
  collectPdf,
  getPdfJob,
  printPdf,
  queuePdf,
  watchPdfJob,
  type PdfJob,
  type PrintPdfOptions,
} from '../src/index.ts';
import { FakeElliot } from './fake-elliot.ts';

let elliot: FakeElliot;
let options: { url: string; apiKey: string };

const print = (other: Partial<PrintPdfOptions> = {}) =>
  printPdf('<p>ä</p>', { ...options, ...other });

const json = (body: object) => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const stream = (...jobs: PdfJob[]) => ({
  status: 200,
  headers: { 'content-type': 'text/event-stream' },
  body: `\n${jobs.map((job, id) => `id: ${id}\ndata: ${JSON.stringify(job)}\n\n`).join('')}`,
});

async function watch(): Promise<string[]> {
  const states = [];

  for await (const { state } of watchPdfJob('job-1', options)) {
    states.push(state);
  }

  return states;
}

beforeEach(async () => {
  elliot = new FakeElliot();
  await elliot.start();
  options = { url: elliot.url, apiKey: 'key' };
});

afterEach(() => elliot.stop());

it('sends the document and returns the PDF', async () => {
  assert.equal(Buffer.from(await print()).toString(), '%PDF');

  const [{ request, query, body }] = elliot.requests;

  assert.equal(request.method, 'POST');
  assert.match(request.url!, /^\/print\/now\?/);
  assert.equal(request.headers['x-api-key'], 'key');
  assert.equal(request.headers['content-type'], 'text/html; charset=utf-8');
  assert.deepEqual(Object.fromEntries(query), {
    outputType: 'pdf',
    injectPolyfill: 'true',
    offline: 'false',
  });
  assert.equal(body, '<p>ä</p>');
});

it('passes on the options and keeps the path of the address', async () => {
  await print({
    url: `${elliot.url}/elliot/`,
    offline: true,
    injectPolyfill: false,
    compressionLevel: 4,
    timeout: 5000,
  });

  const [{ request, query }] = elliot.requests;

  assert.match(request.url!, /^\/elliot\/print\/now\?/);
  assert.deepEqual(Object.fromEntries(query), {
    outputType: 'pdf',
    injectPolyfill: 'false',
    offline: 'true',
    compressionLevel: '4',
    timeout: '5000',
  });
});

for (const [body, message] of [
  ['{"statusCode":401,"message":"Unauthorized"}', 'Unauthorized (401)'],
  [
    '{"message":["timeout must be positive","other"]}',
    'timeout must be positive, other (401)',
  ],
  ['<h1>Proxy</h1>', 'Unauthorized (401)'],
]) {
  it(`throws the error of Elliot for ${body}`, async () => {
    elliot.response = { status: 401, headers: {}, body };

    await assert.rejects(print(), {
      name: 'ElliotError',
      status: 401,
      message: `Elliot could not print the document: ${message}`,
    });
  });
}

it('does not accept anything else than a PDF', async () => {
  elliot.response = {
    status: 200,
    headers: { 'content-type': 'text/html' },
    body: 'Login',
  };

  await assert.rejects(print(), /did not answer with a PDF/);
});

it('does not send the key to another address', async () => {
  const other = new FakeElliot();

  await other.start();
  elliot.response = { status: 307, headers: { location: other.url }, body: '' };

  await assert.rejects(print());
  assert.equal(other.requests.length, 0);

  other.stop();
});

it('can be cancelled', async () => {
  await assert.rejects(print({ signal: AbortSignal.abort() }), /aborted/);
});

it('adds a document to the queue', async () => {
  elliot.response = json({ id: 'job-1' });

  assert.equal(
    await queuePdf('<p>ä</p>', {
      ...options,
      callbackUrl: 'https://app.test/?a=b&c',
    }),
    'job-1',
  );

  const [{ request, query, body }] = elliot.requests;

  assert.match(request.url!, /^\/print\/soon\?/);
  assert.equal(query.get('callbackUrl'), 'https://app.test/?a=b&c');
  assert.equal(body, '<p>ä</p>');
});

it('returns the state of a job', async () => {
  elliot.response = json({ state: 'failed', error: 'Timeout' });

  assert.deepEqual(await getPdfJob('job-1', options), {
    state: 'failed',
    error: 'Timeout',
  });
  assert.equal(elliot.requests[0].request.url, '/print/soon/jobs/job-1');
});

it('follows a job until it is completed', async () => {
  elliot.response = stream(
    { state: 'waiting' },
    { state: 'loading' },
    { state: 'completed' },
  );

  assert.deepEqual(await watch(), ['waiting', 'loading', 'completed']);
  assert.equal(elliot.requests[0].request.url, '/print/soon/jobs/job-1/listen');
});

it('notices when a job is gone or the connection ends', async () => {
  elliot.response = stream(
    { state: 'loading' },
    { state: 'removed', error: 'Job not found' },
  );
  await assert.rejects(watch(), { name: 'ElliotError', status: 404 });

  elliot.response = stream({ state: 'loading' });
  await assert.rejects(watch(), { name: 'ElliotError', status: 502 });
});

it('collects the PDF and removes it unless it should be kept', async () => {
  assert.equal(
    Buffer.from(await collectPdf('job-1', options)).toString(),
    '%PDF',
  );
  await collectPdf('job-1', { ...options, keep: true });

  assert.deepEqual(
    elliot.requests.map(({ request }) => request.url),
    [
      '/print/soon/jobs/job-1/collect?cleanupJob=true',
      '/print/soon/jobs/job-1/collect?cleanupJob=false',
    ],
  );
});

for (const id of ['..', '../now', 'a/b', 'a?b', '']) {
  it(`does not ask for the job "${id}"`, async () => {
    await assert.rejects(getPdfJob(id, options), { status: 404 });
    assert.equal(elliot.requests.length, 0);
  });
}
