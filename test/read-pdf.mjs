// Prints the text of every page of the PDF from stdin. A separate process,
// because jest can't load the ES modules of pdfjs-dist.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buffer } from 'stream/consumers';

const data = new Uint8Array(await buffer(process.stdin));
const pdf = await getDocument({ data, verbosity: 0 }).promise;
const pages = [];

for (let i = 1; i <= pdf.numPages; i++) {
  const { items } = await (await pdf.getPage(i)).getTextContent();

  pages.push(items.map(({ str }) => str).join(''));
}

process.stdout.write(JSON.stringify(pages));
