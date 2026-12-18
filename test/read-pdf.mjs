// Prints the content that the tests need of the PDF from stdin. A separate
// process, because jest can't load the ES modules of pdfjs-dist.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buffer } from 'stream/consumers';

const data = new Uint8Array(await buffer(process.stdin));
const pdf = await getDocument({ data, verbosity: 0 }).promise;
const pages = [];
const tags = [];

function collectTags(node) {
  if (!node?.role) return;

  if (!['Root', 'NonStruct'].includes(node.role)) {
    tags.push(node.alt ? `${node.role}: ${node.alt}` : node.role);
  }

  node.children.forEach(collectTags);
}

for (let i = 1; i <= pdf.numPages; i++) {
  const page = await pdf.getPage(i);
  const { items } = await page.getTextContent();

  pages.push(items.map(({ str }) => str).join(''));
  collectTags(await page.getStructTree());
}

const { info } = await pdf.getMetadata();
const attachments = [];

for (const [id, { filename }] of (await pdf.getAttachments()) ?? []) {
  attachments.push({
    name: filename,
    content: Buffer.from(await pdf.getAttachmentContent(id)).toString(),
  });
}

process.stdout.write(
  JSON.stringify({
    pages,
    tags,
    title: info.Title,
    lang: info.Language,
    attachments,
  }),
);
