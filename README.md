<p align="center">
	<img src="docs/logo.png" alt="elliot logo" height="250px" />
</p>

# Elliot

Elliot is a web service that converts HTML to PDFs with [Paged.js](https://pagedjs.org).

## Getting started

```sh
docker run -p 3000:3000 --cap-add=SYS_ADMIN -e API_KEY=secret valentinschabschneider/elliot
```

This is everything that is needed to print:

```sh
curl "http://localhost:3000/print/now?outputType=pdf" -H "X-API-KEY: secret" -H "Content-Type: text/html" -d "<h1>Hello</h1>" -o hello.pdf
```

The image contains Chromium. Its sandbox protects Elliot from the documents that are printed and needs `--cap-add=SYS_ADMIN`, in a compose file `cap_add: [SYS_ADMIN]`. If you only print documents that you trust, you can use `CHROMIUM_SANDBOX=false` instead.

### Larger setups

- With `BROWSERLESS_ENDPOINT`, Elliot prints with [Browserless](https://www.browserless.io) and does not start Chromium. `--cap-add=SYS_ADMIN` is not needed then.
- With `REDIS_URL`, the print jobs are stored in Redis. Without it they are kept in memory. Waiting jobs and results that were not collected are then lost when Elliot restarts, and every instance only knows its own jobs.

There is an example with both in [docs/docker](/docs/docker).

## Demo

Check out the [repo (valentinschabschneider/elliot-demo)](https://github.com/valentinschabschneider/elliot-demo) or the hosted version at https://elliot-demo.pages.dev.

## OpenAPI documentation

View the OpenAPI documentation of the hosted demo at https://elliot.up.railway.app/api or locally via http://localhost:3000/api with your browser.

## Making requests

There are some things you should know before making requests to Elliot.
First of all there are two different ways to generate PDF's. Synchronous (`now`) and asynchronous (`soon`).
In the background they are basically doing the same thing, but the print `now` endpoints wait for the print job to finish and then returns the result.
The print `soon` endpoint returns a job id with whicht you can check the job status and collect the result later.

For Node.js there is a client, [elliot-client](/packages/client).

### Input types

`http` and `https` URL's and raw HTML are supported. To print a local file, send its content as raw HTML.

### Hooks

You can delay the printing or run something after the pagination with `before` and `after`. Both run exactly once and count towards the timeout.

```html
<script>
  window.PagedConfig = {
    before: () => fetchEverythingThatIsNeeded(),
    after: (flow) => console.log(flow.total),
  };
</script>
```

If your HTML already contains Paged.js, set `injectPolyfill=false`. `PagedConfig.auto` is ignored, Elliot always starts the pagination itself.

### Offline printing

With `offline=true` nothing is loaded from the network during the print. This only works with raw HTML that contains all of its styles, images, fonts and scripts. It can't be combined with `url` or `additionalScript`. Scripts from `ADDITIONAL_SCRIPTS` are loaded by Elliot beforehand and still work.

### Additional scripts

`additionalScript` only accepts `http` and `https` URL's. File paths can only be used in the `ADDITIONAL_SCRIPTS` environment variable.

### Listening to a job

`/print/soon/jobs/:jobId/listen` sends the job status as server-sent events and needs the `X-API-KEY` header like all other endpoints. The `EventSource` of the browser can't send headers, so listen from your server or use a client that is based on `fetch`. The stream ends when the job is completed, failed or removed.

### Callbacks

`callbackUrl` is called with the job id and status when a job is done. The `httpHeader` values are only used to load the page and are not sent to the callback.

### Cookies

`cookie` takes the same format as a `Set-Cookie` header, for example `session=abc; Path=/`. Without a `Domain` the cookie is only sent to the host of `url`. Raw HTML has no host, so there every cookie needs a `Domain`.

### Output types

Elliot is able to output PDF's and HTML. The HTML output is a kind of preview of what the generated PDF would look like.

### Tagged PDF's

PDF's contain the structure of the document, such as headings, lists, tables and the text alternatives of images, so that screen readers can use them. Set the `lang` of your HTML as well. With `tagged=false` the files get smaller.

The compression removes the tags. With `tagged=true` the request is refused if the PDF would be compressed, by the request itself or by `COMPRESSION_LEVEL`.

Paged.js splits the content into pages, so a paragraph or table that continues on the next page is a new paragraph or table there. The headers and footers of the pages are not part of the structure. The result does not conform to PDF/UA.

### PDF/A and electronic invoices

`pdfa=2b` or `pdfa=3b` creates a PDF/A for archiving. It can be combined with the compression. The conversion removes the tags, so `tagged=true` is refused.

A file can be attached to a PDF/A-3. Send the HTML and the file as `multipart/form-data` for that, with the names `html` and `attachment`. It works with `now` and `soon`, and instead of `html` you can also use `url`.

```sh
curl "http://localhost:3000/print/now?outputType=pdf&pdfa=3b&facturxProfile=EN%2016931" \
  -H "X-API-KEY: ..." \
  -F "html=@invoice.html" \
  -F "attachment=@factur-x.xml;type=text/xml" \
  -o invoice.pdf
```

With `facturxProfile` the metadata of Factur-X and ZUGFeRD is added. It can be `MINIMUM`, `BASIC WL`, `BASIC`, `EN 16931`, `EXTENDED` or `XRECHNUNG`, and has to be the profile of the XML file. The file has to be called `factur-x.xml` or `xrechnung.xml`.

Your app has to create the XML file. Elliot embeds it as it is, and does not check if it is valid or has the same content as the HTML.

| Parameter                | Description                                                                               | Default                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `attachmentRelationship` | What the file is to the PDF: `Source`, `Data`, `Alternative`, `Supplement`, `Unspecified` | `Unspecified`. With a profile `Alternative`, or `Data` for `MINIMUM` and `BASIC WL` |
| `facturxVersion`         | Version of Factur-X in the metadata                                                       | `1.0`                                                                               |

### Logs

Every print is logged with its id, how long it took and, if it failed, the error with its stack trace. For `print/soon` it is the id of the job.

```
Print 2f6c1c9e-... started (pdf)
Print 2f6c1c9e-... finished after 1840 ms
```

### Health check

`GET /health` checks if the browser (Browserless or the local Chromium) and Redis can be reached and needs no API key. It answers with the status 200 and `{ "status": "ok", "browser": "up", "redis": "up" }`, or with 503 if one of them is down. Without `REDIS_URL`, `redis` is left out. The reason is in the log. Elliot itself works if there is any answer, so don't restart it because of a 503.

## Configuration

### Environment variables

| Name                        | Description                                                                                                          | Default |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------- |
| REDIS_URL                   | Where the print jobs are stored. If not set, they are kept in memory.                                                |         |
| API_KEY                     | Highly recomended if not run in a private network.                                                                   |         |
| BROWSERLESS_ENDPOINT        | The browser to print with. If not set, Elliot starts Chromium itself.                                                 |         |
| BROWSER_CONCURRENCY         | How many documents the local Chromium prints at the same time. The others wait, which counts towards the timeout.    | 5       |
| CHROMIUM_SANDBOX            | Set it to `false` to start the local Chromium without its sandbox. Only do this for documents that you trust.        | true    |
| QUEUE_CONCURRENCY           | How many jobs of the queue are processed at the same time.                                                           | 1       |
| MAX_TIMEOUT                 | Maximum amount of miliseconds that the generation should last, hooks included. Will cancel the request when reached. | 10000   |
| PERSIST_PERIOD              | How long finished and failed jobs should be persisted in miliseconds if not cleaned up on collect.                   | 3600000 |
| ADDITIONAL_SCRIPTS          | Additional js code that will be run in every print. Very useful for handlers.                                        | []      |
| HTTP_HEADERS                | HTTP headers that will be set on the get request for the page to be printed. Example: {"test":"true", "test2":"0.5"} | {}      |
| CLEANUP_JOB_AFTER_COLLECTED | Clean up the job data after the result has been collected.                                                           | false   |
| ENABLE_DASHBOARDS           | Enable the `/api` and `/bull-board` routes. `/bull-board` also needs `BULL_BOARD_PASSWORD`.                          | false   |
| DEBUG                       | This is passed to pagedjs-cli.                                                                                       | false   |
| BULL_BOARD_PASSWORD         | Basic-Auth password for the queues dashboard                                                                         |         |
| MAX_HTML_SIZE               | Largest raw HTML document or attachment that is accepted, for example `500kb` or `10mb`.                             | 10mb    |
| COMPRESSION_LEVEL           | Compression level for the generated PDF file. Between 0 (no compression) and 5 (maximum compression)                 | 0       |

Special characters in the token of `BROWSERLESS_ENDPOINT` have to be URL-encoded, for example `%23` for `#`.

## General info

This project is basically an api wrapper around the [pagedjs-cli](https://gitlab.coko.foundation/pagedjs/pagedjs-cli) package with a few additional tweaks and features.
The main difference is that you can skip the polyfill script injection. This allows you to have the polyfill import + additional handlers inside your HTML.

### Included static files

For your convenience Elliot exposes a view static files that can come in handy (preview styles / handlers / text rendering fixes). You can find them under [/src/static](/src/static) which is also exposed under `/static` when hosted. View the demo sources to see how to use them.

## Contribute

Use the included `.devcontainer` as your dev environment.

`pnpm test` runs the unit tests. The print tests (`pnpm run build && pnpm run test:e2e`) run with Redis and Browserless if `REDIS_URL` and `BROWSERLESS_ENDPOINT` are set, and without them otherwise. Pages are served from your machine. The browser has to reach it as `host.docker.internal`. If it can't, set `TEST_HOST`, for the local Chromium to `127.0.0.1`. The PDF/A tests also need Ghostscript and [veraPDF](https://verapdf.org), set `VERAPDF` to its command. They are skipped without it.
