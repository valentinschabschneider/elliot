import {
  AFRelationship,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRef,
} from 'pdf-lib';

import { Compression } from '../whatever/compression-levels';
import { createXmp } from './create-xmp';
import { PdfaOptions } from './pdfa-options.interface';
import { runGhostscript } from './run-ghostscript';

const toSeconds = (date: Date) => new Date(Math.floor(+date / 1000) * 1000);

/** Creates a PDF/A with the metadata of the original and the attachment. */
export async function convertToPdfa(
  file: Uint8Array,
  { level, attachment }: PdfaOptions,
  compression?: Compression,
): Promise<Uint8Array> {
  const original = await PDFDocument.load(file, { updateMetadata: false });
  const pdf = await PDFDocument.load(
    await runGhostscript(file, level, compression),
    { updateMetadata: false },
  );
  // The dates of a PDF have no milliseconds
  const now = toSeconds(new Date());
  const metadata = {
    title: original.getTitle(),
    author: original.getAuthor(),
    subject: original.getSubject(),
    keywords: original.getKeywords(),
    creator: original.getCreator(),
    producer: original.getProducer(),
    createdAt: original.getCreationDate() ?? now,
    modifiedAt: now,
  };

  // Ghostscript drops all of this
  if (metadata.title) pdf.setTitle(metadata.title);
  if (metadata.author) pdf.setAuthor(metadata.author);
  if (metadata.subject) pdf.setSubject(metadata.subject);
  if (metadata.keywords) pdf.setKeywords([metadata.keywords]);
  if (metadata.creator) pdf.setCreator(metadata.creator);
  if (metadata.producer) pdf.setProducer(metadata.producer);
  pdf.setCreationDate(metadata.createdAt);
  pdf.setModificationDate(metadata.modifiedAt);

  const lang = original.catalog.get(PDFName.of('Lang'));
  if (lang) {
    pdf.catalog.set(
      PDFName.of('Lang'),
      PDFHexString.fromText(
        (original.context.lookup(lang) as PDFHexString).decodeText(),
      ),
    );
  }

  const metadataName = PDFName.of('Metadata');
  const oldXmp = pdf.catalog.get(metadataName);
  if (oldXmp instanceof PDFRef) pdf.context.delete(oldXmp);

  const xmp = createXmp({
    ...metadata,
    level,
    facturx: attachment?.facturx && {
      ...attachment.facturx,
      fileName: attachment.name,
    },
  });
  pdf.catalog.set(
    metadataName,
    pdf.context.register(
      pdf.context.stream(Buffer.from(xmp), {
        Type: 'Metadata',
        Subtype: 'XML',
      }),
    ),
  );

  if (attachment) {
    await pdf.attach(
      Buffer.from(attachment.content, 'base64'),
      attachment.name,
      {
        mimeType: attachment.mimeType,
        afRelationship: AFRelationship[attachment.relationship],
        creationDate: now,
        modificationDate: now,
      },
    );
  }

  return pdf.save();
}
