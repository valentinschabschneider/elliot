# Printing finished HTML from SvelteKit

Status: all stages are implemented. Written 2026-12-18 and revised
after an independent review the same day. The findings describe Elliot 0.6.1, before
stage 1.

## Goal

A SvelteKit app loads its own data, renders a document (for example an invoice
that requires a login) and produces **one self-contained HTML string**. The
browser preview and Elliot both use that same string. Elliot only paginates and
prints it, and never needs the user's session.

## The problem today

Elliot is given a URL plus the user's cookies. It opens the page in the
Browserless container, where the whole app runs: hydration, analytics such as
PostHog, and Paged.js on top. Anything those scripts do to the page ends up in
the PDF.

## Findings

Each finding is marked **tested** (reproduced in a throwaway SvelteKit 2 app,
using the patched `pagedjs-cli` printer and headless Edge) or **read** (from the
code only). The full Elliot service with Browserless was not run.

### Elliot

| # | Finding | Where | Basis |
| --- | --- | --- | --- |
| E1 | Raw HTML over 100 KB is rejected with a 413, because the `text/html` body parser uses its default limit. Paged.js alone is about 900 KB unminified. | `src/main.ts` | tested with the same parser and options |
| E2 | Raw HTML with `injectPolyfill=false` fails with `Cannot read properties of undefined (reading 'before')`. The config is set with `evaluateOnNewDocument`, which does not run for `setContent`. Setting `window.PagedConfig = { auto: false }` in the HTML avoids it. | `patches/pagedjs-cli@0.4.3.patch` | tested |
| E3 | Relative addresses in raw HTML (stylesheet links, and `url()` or `@import` inside a `<style>`) make Paged.js fail with `Invalid URL`, because the page address is `about:blank`. | Paged.js | tested |
| E4 | Cookies without a `Domain` make the print fail. | `patches/pagedjs-cli@0.4.3.patch`, `src/pagedjs/pagedjs.service.ts` | tested |
| E5 | Extra headers go out with every request the page makes, third parties included, and their values are logged. They are also sent to the callback URL. | `src/pagedjs/pagedjs.service.ts` | read |
| E6 | Elliot offers no way to block network requests during a print. The printer has `allowRemote` and `allowedDomains`, but Elliot does not expose them. Offline mode also stops WebSockets, which request interception lets through. | `src/whatever/`, `src/pagedjs/` | read, offline mode tested |
| E7 | There are no automated tests. | | read |
| E8 | `before` and `after` hooks run twice, and `after` also runs once before pagination. Paged.js calls them on load even with `auto: false`, then the printer calls them again. | `patches/pagedjs-cli@0.4.3.patch` | tested |
| E9 | `MAX_TIMEOUT` does not cover pagination. A `before` hook that never finishes hangs past the limit, and with the default concurrency of 1 it holds up the queue. | `patches/pagedjs-cli@0.4.3.patch`, `src/queue/printer-queue.consumer.ts` | tested in the printer |
| E10 | The cleanup only removes completed jobs, so failed jobs keep their full input. PDFs are stored as JSON number arrays, several times their size. | `src/queue/printer-queue.service.ts`, `src/whatever/print-pdf.service.ts` | read |
| E11 | HTML output only removes scripts from the `<head>`, loads Toastify from a CDN, and leaves the browser session open when a print fails. | `src/pagedjs/pagedjs.service.ts`, `src/preview/preview.service.ts` | read |
| E12 | The status stream for a job never ends when the job fails. | `src/print/print-soon.controller.ts` | read |

### elliot-svelte

| # | Finding | Basis |
| --- | --- | --- |
| S1 | Client scripts change the PDF: a 180px box added in `onMount` was printed and pushed the invoice down. | tested |
| S2 | `config` is set in `onMount`, after Paged.js has read `window.PagedConfig`, and is nested under a `config` key. It has no effect. | read |
| S3 | Handlers are imported without waiting for them, so they may register after pagination has started. | read |
| S4 | `injectPolyfill` defaults to true, so Elliot loads a second Paged.js on top of the bundled one. The document is then paginated twice. The README does not mention it. | tested |
| S5 | `ImageLoadingHandler` does not return its promise, so it does not delay anything. Paged.js already waits for images during layout, so it may not be needed. The copy in Elliot's `src/static/handler` has the same problem. | read |

Found while working on stage 3 (tested): production builds with the published 0.0.4
contain no Paged.js, because `sideEffects` in its `package.json` let bundlers drop it.
Elliot then has to inject it, which hid S4 in production.

### The approach works in SvelteKit

Tested on SvelteKit 2.70.4: a server endpoint used `event.fetch` on an
authenticated page with `csr = false`. The result had the right user's data, no
scripts, inlined styles (`inlineStyleThreshold: Infinity`) and an inlined image.
Without a session it returned 401. Elliot's printer produced a correct 3-page PDF
from it. SvelteKit leaves a disabled
stylesheet link behind that has to be removed (see E3).

Two things do not work by themselves:

- **Built CSS and fonts cannot be read with `event.fetch`** (tested). It works in
  `vite dev`, but returns 404 for `_app/immutable/assets/...` after a production
  build. Only files in `static/` work. `inlineStyleThreshold` is also an app-wide
  setting that a library cannot choose for the app.
- **`csr = false` does not remove the root layout or `app.html`** (tested).
  Navigation from the root layout and scripts in `app.html` are still in the page.

### Newer dependency versions

| Dependency | Used | Available | Conclusion |
| --- | --- | --- | --- |
| `pagedjs` | 0.4.3 | 0.4.3 stable, 0.5.0-beta.2 | Stay. In a 90-row table test the beta did not repeat the header either, and it narrowed columns after page 1 (4 pages instead of 3). |
| `pagedjs-cli` | 0.4.3, patched | 0.4.3 stable, 0.5.0-beta.2 | The beta contains `disableScriptInjection` and `extraHTTPHeaders`, but no cookies. It sets the config the same way, so E2 likely remains. |
| `@sveltejs/kit` | 2 | 3.5.3 | Version 3 rejects `svelte.config.js`; configuration moved into the Vite plugin. The helper has to be tested on both. |
| Chromium | Browserless 2.31 | newer | Since 131 it supports page margin boxes and counters natively. In our test it also repeated table headers without Paged.js. |

Paged.js 2.0 is in active development, with no release or date as of 2026-12-18.
Work happens on the `pagedNG` branch, in open pull requests and in the separate
`fragmentainers` engine, which has code and tests for repeating table headers (not
tried here). Decision: stay on 0.4.3 and keep Paged.js easy to swap.

## Stages

Each stage is its own branch and pull request.

| Stage | Project | Needs |
| --- | --- | --- |
| 1. Accept and store large HTML | Elliot | nothing |
| 2. Print self-contained HTML reliably | Elliot | 1 |
| 3. Fix the existing component | elliot-svelte | nothing |
| 4. Page to finished HTML | elliot-svelte | 3 |
| 5. Print and preview | elliot-svelte | 2 and 4 |
| 6. SvelteKit 3 and one real invoice | both | 5 |

### Stage 1: accept and store large HTML (Elliot)

- Add a `MAX_HTML_SIZE` environment variable, default `10mb`, for the `text/html`
  body parser. Document it in the README and `.env.example`.
- Clean up failed jobs too, and drop the HTML, cookies and headers from a job once
  it and its callback are finished.
- Store PDFs as base64 instead of number arrays.
- End the status stream when a job fails or disappears.
- Moved here from stage 2: raw HTML with its own Paged.js works without setting
  `PagedConfig` (E2), hooks run exactly once (E8), and one time limit covers the whole
  print and always closes the browser session (E9, part of E11).

Done when a 2 MB document prints through `print/now`, one over the limit gets a
clear 413, and a failed job leaves no document content in Redis.

### Stage 2: print self-contained HTML reliably (Elliot)

- First add a baseline test that prints a page by URL and checks page count and
  text, and run it in CI with a browser.
- Add an option to print offline. Bundle Toastify, and load configured scripts by
  content so both still work offline.
- Remove body scripts from HTML output as well, so it is not paginated again.
- Log header names only, and stop sending page headers to callbacks.

Done when tests cover: URL, HTML with its own Paged.js, HTML with the injected one,
hooks running once, a hanging document failing at the limit, and an offline print.

### Stage 3: fix the existing component (elliot-svelte)

- Fix S2 and S3, so `config` and handlers are ready before Paged.js starts.
- Document `injectPolyfill=false` (S4). Remove or fix `ImageLoadingHandler` (S5).

Done when the example page shows that `config` and the repeating header take effect
on every load.

### Package layout

elliot-svelte moved from the deckweiss organization to
[valentinschabschneider/elliot-svelte](https://github.com/valentinschabschneider/elliot-svelte)
and is one package with an import for each part, so that preview and finished HTML
always use the same Paged.js, styles and handlers:

- `elliot-svelte`: the preview component, page styles and handlers
- `elliot-svelte/kit`: `renderPrintable` (stage 4)
- `elliot-svelte/vite`: the plugin that embeds print CSS and fonts (stage 4)
- `elliot-svelte/api`: the wrapper for Elliot's API, without Svelte (stage 5)

### Stage 4: page to finished HTML (elliot-svelte)

- `renderPrintable(event, path)` fetches the page with `event.fetch` and fails on
  redirects, non-200 answers and pages that still have client-side rendering on.
- Inline styles, images and fonts in a way that works after a production build.
  Decide first between a small Vite plugin that embeds print CSS and fonts at build
  time (preferred, no extra requests) and fetching them over HTTP from a
  configurable address.
- Remove all scripts except those marked to be kept, then add one minified Paged.js
  and the chosen handlers, escaping `</script`.
- Keep Paged.js behind one small internal module: which script is added, how handlers
  are registered and how pagination starts. Nothing else in the package uses the
  Paged.js API directly, so a later move to 2.0 touches one place.
- Document the route setup: app navigation and analytics in an `(app)` group, print
  pages in a `(print)` group, and nothing but the bare minimum in the root layout.

Done when a logged-in example with a web font, Tailwind and an image gives HTML
without any external address, tested on a production build with `adapter-node`.

### Stage 5: print and preview (elliot-svelte)

- `printPdf(html, options)` sends the HTML to Elliot from the server, so the API key
  stays private, and asks for offline printing by default.
- The preview shows the same string, for example in an iframe. Check that it works
  with a content security policy.
- Replace the README example with the logged-in invoice.

Done when preview and PDF have the same page breaks in Chromium.

### Stage 6: SvelteKit 3 and one real invoice

Done: elliot-svelte is built with SvelteKit 3 and tested with 2 and 3. Instead of moving a
real invoice, its example app has one with the same parts: a table over several pages with
a repeated header, totals, and a header and footer with the page count on every page.

It showed that Paged.js can lose a table row at the end of a page if only the padding of
the row has no space left. This is fixed in elliot-svelte and in Elliot's own copy of
Paged.js, so URL printing has the fix too. URL printing stays available.

### Later: Chromium's own paging

Possible option for simple documents. Paged.js stays necessary for the page
preview and for running headers built from elements.

## Limits

- Content created only in the browser, such as charts drawn in `onMount`, is
  missing unless it is rendered on the server or its script is included on purpose.
- Data must be ready in `load`. Streamed promises need client-side JavaScript.
- `renderPrintable` needs a logged-in request, so it does not cover background jobs
  without one.
- Page breaks only match between preview and PDF in Chromium with the same fonts.

## Alternatives considered

- **Render a component directly, like better-svelte-email.** Skips `load` and
  layouts, and its styling targets email.
- **Keep the URL and block known scripts.** Smallest change, but each new script
  can break the PDF again, and the session still goes through Elliot.
- **Capture the page in the user's browser.** Includes whatever that browser did
  to the page, scripts included.

## Open questions

1. Vite plugin or HTTP for styles and fonts (stage 4)? Decided: a Vite plugin.
2. Should Elliot keep cookie and header passing long term, or only for URLs?
