import { ChildProcess, spawn } from 'child_process';
import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';
import { join } from 'path';

export const API_KEY = 'test';

const root = join(__dirname, '..');

/** Runs the built service the way it runs in production. */
export class Elliot {
  private process: ChildProcess;
  private output = '';

  constructor(
    private readonly port: number,
    private readonly env: Record<string, string> = {},
  ) {}

  async start(): Promise<void> {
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
