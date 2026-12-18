# elliot-client

Client for [Elliot](https://github.com/valentinschabschneider/elliot), a web service that converts HTML to PDFs with [Paged.js](https://pagedjs.org). It has no dependencies and works with Node.js 20 and newer.

```ts
import { printPdf } from 'elliot-client';

const elliot = {
  url: 'http://localhost:3000',
  apiKey: process.env.ELLIOT_API_KEY,
};
const pdf = await printPdf('<h1>Hello</h1>', elliot);

await writeFile('hello.pdf', Buffer.from(pdf));
```

| Option             | Description                                                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `url`              | Address of Elliot.                                                                                                                 |
| `apiKey`           | API key of Elliot. Only use it on the server, everybody who has it can print.                                                      |
| `offline`          | Prints without network access, so nothing in the document can reach other addresses. The HTML has to be complete. Default: `false` |
| `injectPolyfill`   | Adds Paged.js to the document. Turn it off if the HTML already contains it. Default: `true`                                        |
| `compressionLevel` | From 1 (best quality) to 5 (smallest file). Not compressed by default.                                                             |
| `timeout`          | How long Elliot can take to print, in milliseconds.                                                                                |
| `signal`           | An `AbortSignal` that stops waiting for the answer.                                                                                |

All functions throw an `ElliotError` with the `status` and message of Elliot if something fails.

## Printing with the queue

`printPdf` waits for the PDF. For large documents, or many at once, add them to the queue and collect them later.

```ts
import { collectPdf, queuePdf, watchPdfJob } from 'elliot-client';

const id = await queuePdf(html, elliot);

for await (const { state, error } of watchPdfJob(id, elliot)) {
  if (state === 'failed') throw new Error(error);
}

const pdf = await collectPdf(id, elliot);
```

| Function                   | Description                                                                                                                 |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `queuePdf(html, options)`  | Returns the id of the job. Has the same options as `printPdf`, and `callbackUrl`.                                           |
| `getPdfJob(id, options)`   | Returns the current `state`, and the `error` if the job has failed.                                                         |
| `watchPdfJob(id, options)` | Returns every new state until the job is `completed` or `failed`.                                                           |
| `collectPdf(id, options)`  | Returns the PDF and removes it from Elliot. With `keep: true` it can be collected again, until `PERSIST_PERIOD` has passed. |

- Everybody who is logged in could ask for any id. Save the id together with the user, and check it before you return a state or a PDF.
- With `callbackUrl`, Elliot sends a `POST` request with `{ jobId, state, error }` when the job is completed or has failed. The request has no signature, so put a secret into the address and ask for the state with `getPdfJob` before you rely on it.
