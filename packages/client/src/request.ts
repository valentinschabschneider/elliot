export interface ElliotOptions {
  /** Address of Elliot, such as `https://elliot.example.com`. */
  url: string | URL;
  /** Only use it on the server, everybody who has it can print. */
  apiKey: string;
  /** Stops waiting for the answer. */
  signal?: AbortSignal;
}

export interface PrintOptions extends ElliotOptions {
  /**
   * Prints without network access, so nothing in the document can reach other addresses.
   * The HTML has to contain everything it needs. Default: `false`
   */
  offline?: boolean;
  /**
   * Adds Paged.js to the document. Turn it off if the HTML already contains it. Default: `true`
   */
  injectPolyfill?: boolean;
  /** From 1 (best quality) to 5 (smallest file). Not compressed by default. */
  compressionLevel?: 0 | 1 | 2 | 3 | 4 | 5;
  /** How long Elliot can take to print, in milliseconds. Elliot has a limit of its own. */
  timeout?: number;
}

/** Elliot answered, but not with what was asked for. */
export class ElliotError extends Error {
  override readonly name = 'ElliotError';

  /** Status code of the response */
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Errors of Elliot are JSON, but a proxy in front of it can answer with anything. */
async function getErrorMessage(response: Response): Promise<string> {
  const text = await response.text();

  try {
    const { message } = JSON.parse(text);

    if (message) return [message].flat().join(', ');
  } catch {
    // Not from Elliot
  }

  return response.statusText || 'Unknown error';
}

/** Sends a request to Elliot. Throws an `ElliotError` that starts with `failure` if it fails. */
export async function request(
  path: string,
  { url, apiKey, signal }: ElliotOptions,
  failure: string,
  init: { method?: string; query?: Record<string, string>; html?: string } = {},
): Promise<Response> {
  const endpoint = new URL(`${String(url).replace(/\/+$/, '')}${path}`);

  for (const [name, value] of Object.entries(init.query ?? {})) {
    endpoint.searchParams.set(name, value);
  }

  const response = await fetch(endpoint, {
    method: init.method,
    headers: {
      'x-api-key': apiKey,
      ...(init.html !== undefined && {
        'content-type': 'text/html; charset=utf-8',
      }),
    },
    body: init.html,
    // Would send the document and the key to another address
    redirect: 'error',
    signal,
  });

  if (!response.ok) {
    throw new ElliotError(
      `${failure}: ${await getErrorMessage(response)} (${response.status})`,
      response.status,
    );
  }

  return response;
}

/** Sends a document to one of the print endpoints. */
export function requestPrint(
  path: string,
  html: string,
  {
    offline = false,
    injectPolyfill = true,
    compressionLevel,
    timeout,
    ...options
  }: PrintOptions,
  query: Record<string, string> = {},
): Promise<Response> {
  return request(path, options, 'Elliot could not print the document', {
    method: 'POST',
    html,
    query: {
      outputType: 'pdf',
      injectPolyfill: String(injectPolyfill),
      offline: String(offline),
      ...(compressionLevel && { compressionLevel: String(compressionLevel) }),
      ...(timeout && { timeout: String(timeout) }),
      ...query,
    },
  });
}

export async function readPdf(response: Response): Promise<ArrayBuffer> {
  if (!response.headers.get('content-type')?.startsWith('application/pdf')) {
    await response.body?.cancel();

    throw new ElliotError(
      `${new URL(response.url).origin} did not answer with a PDF.`,
      response.status,
    );
  }

  return response.arrayBuffer();
}
