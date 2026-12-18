import { ChildProcess, spawn } from 'child_process';
import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';
import { join } from 'path';

export const API_KEY = 'test';

const root = join(__dirname, '..');

/**
 * Every service that runs at the same time needs a database of its own, they
 * would work on the same queue otherwise.
 */
export function redisDatabase(number: number): string | undefined {
  const url = process.env.REDIS_URL;

  return url && new URL(`/${number}`, url).href;
}

/** With a fixed port, the tests could talk to a service of another test run. */
async function findFreePort(): Promise<number> {
  const server = createServer();

  await new Promise<void>((resolve) => server.listen(0, resolve));

  const { port } = server.address() as AddressInfo;

  await new Promise((resolve) => server.close(resolve));

  return port;
}

/** Runs the built service the way it runs in production. */
export class Elliot {
  private process: ChildProcess;
  private output = '';

  private port: number;

  constructor(private readonly env: Record<string, string> = {}) {}

  async start(): Promise<void> {
    this.port = await findFreePort();
    this.process = spawn(process.execPath, ['dist/main'], {
      cwd: root,
      env: {
        ...process.env,
        PORT: `${this.port}`,
        API_KEY,
        MAX_TIMEOUT: '15000',
        ADDITIONAL_SCRIPTS: '[]',
        HTTP_HEADERS: '{}',
        ...this.env,
      },
    });
    this.process.stdout.on('data', (data) => (this.output += data));
    this.process.stderr.on('data', (data) => (this.output += data));

    for (let i = 0; i < 100; i++) {
      if (this.process.exitCode !== null) break;

      try {
        await fetch(`http://127.0.0.1:${this.port}`);
        return;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }

    throw new Error(`Elliot did not start:\n${this.output}`);
  }

  stop(): void {
    this.process?.kill();
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  get logs(): string {
    return this.output;
  }

  /** The output can arrive after the response. */
  async waitForLog(pattern: RegExp): Promise<void> {
    for (let i = 0; i < 50 && !pattern.test(this.output); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    if (!pattern.test(this.output)) {
      throw new Error(`${pattern} is not in the logs:\n${this.output}`);
    }
  }

  request(
    method: string,
    path: string,
    query: Record<string, string> = {},
    body?: string | FormData,
    headers: Record<string, string> = { 'X-API-KEY': API_KEY },
  ): Promise<Response> {
    return fetch(
      `http://127.0.0.1:${this.port}${path}?${new URLSearchParams(query)}`,
      {
        method,
        headers: {
          ...headers,
          ...(typeof body === 'string' && { 'content-type': 'text/html' }),
        },
        body,
      },
    );
  }

  print(
    query: Record<string, string>,
    body?: string | FormData,
  ): Promise<Response> {
    return this.request('POST', '/print/now', query, body);
  }
}

/** Serves pages to the browser and records what was requested. */
export class PageServer {
  readonly requests: { request: IncomingMessage; body: string }[] = [];
  private server: Server;

  constructor(private readonly pages: Record<string, string>) {}

  async start(): Promise<void> {
    this.server = createServer((request, response) => {
      let body = '';
      request.on('data', (data) => (body += data));
      request.on('end', () => {
        this.requests.push({ request, body });
        response.setHeader(
          'content-type',
          request.url.endsWith('.js') ? 'text/javascript' : 'text/html',
        );
        response.setHeader('access-control-allow-origin', '*');
        response.end(this.pages[request.url] ?? '');
      });
    });

    await new Promise<void>((resolve) =>
      this.server.listen(0, '0.0.0.0', resolve),
    );
  }

  stop(): void {
    this.server?.close();
  }

  /** Address for Elliot itself */
  get localUrl(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  /** Address for the browser, which usually runs in a container */
  get browserUrl(): string {
    const host = process.env.TEST_HOST ?? 'host.docker.internal';

    return `http://${host}:${(this.server.address() as AddressInfo).port}`;
  }

  requestsTo(path: string) {
    return this.requests.filter(({ request }) => request.url === path);
  }
}
