import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';

/** Records what it should print and answers with `response`. */
export class FakeElliot {
  readonly requests: {
    request: IncomingMessage;
    query: URLSearchParams;
    body: string;
  }[] = [];
  response: { status: number; headers: Record<string, string>; body: string } =
    {
      status: 201,
      headers: { 'content-type': 'application/pdf' },
      body: '%PDF',
    };

  private server!: Server;

  async start(): Promise<void> {
    this.server = createServer(async (request, response) => {
      const { searchParams } = new URL(request.url!, 'http://elliot.test');

      this.requests.push({
        request,
        query: searchParams,
        body: await text(request),
      });
      response
        .writeHead(this.response.status, this.response.headers)
        .end(this.response.body);
    });

    await new Promise<void>((resolve) =>
      this.server.listen(0, '127.0.0.1', resolve),
    );
  }

  stop(): void {
    this.server?.close();
  }

  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
}
