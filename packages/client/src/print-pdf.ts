import { readPdf, requestPrint, type PrintOptions } from './request.ts';

export type PrintPdfOptions = PrintOptions;

/** Prints a document and returns the content of the PDF. */
export async function printPdf(
  html: string,
  options: PrintPdfOptions,
): Promise<ArrayBuffer> {
  return readPdf(await requestPrint('/print/now', html, options));
}
