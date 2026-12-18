import {
  ElliotError,
  readPdf,
  request,
  requestPrint,
  type ElliotOptions,
  type PrintOptions,
} from './request.ts';

export interface QueuePdfOptions extends PrintOptions {
  /**
   * Elliot sends a `POST` request with a `PdfJobCallback` as JSON to this address when the job is
   * done or has failed. It has no signature, so put a secret into the address.
   */
  callbackUrl?: string | URL;
}

export interface PdfJob {
  /** `completed` and `failed` are final, the others say what Elliot is doing. */
  state:
    | 'waiting'
    | 'starting'
    | 'loading'
    | 'rendering'
    | 'generating'
    | 'postprocessing'
    | 'compressing'
    | 'converting'
    | 'completed'
    | 'failed'
    // Other states of the queue, such as `paused`
    | (string & {});
  /** Why the job has failed. */
  error?: string;
}

export interface PdfJobCallback extends PdfJob {
  jobId: string;
}

export interface CollectPdfOptions extends ElliotOptions {
  /** Keeps the PDF in Elliot, so that it can be collected again. Default: `false` */
  keep?: boolean;
}

/** The id often comes from the address of a request, and must not lead to another endpoint. */
function getJobPath(id: string): string {
  if (!/^[\w-]+$/.test(id)) throw new ElliotError('Job not found', 404);

  return `/print/soon/jobs/${id}`;
}

/** Adds a document to the queue of Elliot. Returns the id of the job without waiting for the PDF. */
export async function queuePdf(
  html: string,
  { callbackUrl, ...options }: QueuePdfOptions,
): Promise<string> {
  const response = await requestPrint(
    '/print/soon',
    html,
    options,
    callbackUrl ? { callbackUrl: String(callbackUrl) } : {},
  );

  return ((await response.json()) as { id: string }).id;
}

/** Returns what the job is doing right now. */
export async function getPdfJob(
  id: string,
  options: ElliotOptions,
): Promise<PdfJob> {
  const response = await request(
    getJobPath(id),
    options,
    'Elliot could not find the job',
  );

  return (await response.json()) as PdfJob;
}

/**
 * Follows a job with `for await`, until it is completed or has failed. Returns every state once,
 * a short one can be missing.
 */
export async function* watchPdfJob(
  id: string,
  options: ElliotOptions,
): AsyncGenerator<PdfJob> {
  const response = await request(
    `${getJobPath(id)}/listen`,
    options,
    'Elliot could not find the job',
  );
  const reader = response
    .body!.pipeThrough(new TextDecoderStream())
    .getReader();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      buffer += value;

      const events = buffer.split('\n\n');

      buffer = events.pop()!;

      for (const event of events) {
        const data = /^data: (.*)$/m.exec(event)?.[1];

        if (!data) continue;
        if (/^event: error$/m.test(event)) throw new ElliotError(data, 500);

        const job: PdfJob = JSON.parse(data);

        // Somebody has collected the PDF, or it was too old
        if (job.state === 'removed')
          throw new ElliotError('Job not found', 404);

        yield job;

        if (job.state === 'completed' || job.state === 'failed') return;
      }
    }
  } finally {
    // Also when the loop around this is left early
    await reader.cancel().catch(() => {});
  }

  throw new ElliotError('Elliot stopped sending the state of the job.', 502);
}

/**
 * Returns the PDF of a completed job, and removes it from Elliot. Throws an `ElliotError` with
 * the status 400 if the job is not completed, and 404 if it does not exist anymore.
 */
export async function collectPdf(
  id: string,
  { keep = false, ...options }: CollectPdfOptions,
): Promise<ArrayBuffer> {
  return readPdf(
    await request(
      `${getJobPath(id)}/collect`,
      options,
      'Elliot could not return the PDF',
      {
        query: { cleanupJob: String(!keep) },
      },
    ),
  );
}
