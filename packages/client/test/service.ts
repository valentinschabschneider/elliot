/** Uses a running service, see client.e2e-spec.ts in the tests of Elliot. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import {
  collectPdf,
  getPdfJob,
  printPdf,
  queuePdf,
  watchPdfJob,
} from '../src/index.ts';

const options = {
  url: process.env.ELLIOT_URL!,
  apiKey: process.env.ELLIOT_API_KEY!,
};
const isPdf = (pdf: ArrayBuffer) =>
  Buffer.from(pdf).subarray(0, 5).toString() === '%PDF-';

it('prints', async () => {
  assert.ok(isPdf(await printPdf('<h1>Hi</h1>', options)));
});

it('passes on the errors', async () => {
  await assert.rejects(printPdf('<h1>Hi</h1>', { ...options, apiKey: 'no' }), {
    name: 'ElliotError',
    status: 401,
  });
  await assert.rejects(
    printPdf('<h1>Hi</h1>', {
      ...options,
      injectPolyfill: false,
      timeout: 1000,
    }),
    /did not load Paged.js/,
  );
});

it('prints with the queue', async () => {
  const id = await queuePdf('<h1>Hi</h1>', options);
  const states: string[] = [];

  for await (const { state } of watchPdfJob(id, options)) states.push(state);

  assert.equal(states.at(-1), 'completed');
  assert.ok(isPdf(await collectPdf(id, { ...options, keep: true })));
  assert.equal((await getPdfJob(id, options)).state, 'completed');

  await collectPdf(id, options);
  await assert.rejects(getPdfJob(id, options), { status: 404 });
});
