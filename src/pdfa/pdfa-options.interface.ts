export const pdfaLevels = ['2b', '3b'] as const;
export type PdfaLevel = (typeof pdfaLevels)[number];

/** What the attachment is to the PDF, as defined by PDF/A-3. */
export const attachmentRelationships = [
  'Source',
  'Data',
  'Alternative',
  'Supplement',
  'Unspecified',
] as const;
export type AttachmentRelationship = (typeof attachmentRelationships)[number];

/** The names that Factur-X and ZUGFeRD use in the metadata of the PDF. */
export const facturxProfiles = [
  'MINIMUM',
  'BASIC WL',
  'BASIC',
  'EN 16931',
  'EXTENDED',
  'XRECHNUNG',
] as const;
export type FacturxProfile = (typeof facturxProfiles)[number];

export interface PdfaAttachment {
  name: string;
  mimeType: string;
  /** Base64, because the options of a print are stored in Redis as JSON. */
  content: string;
  relationship: AttachmentRelationship;
  facturx?: { profile: FacturxProfile; version: string };
}

export interface PdfaOptions {
  level: PdfaLevel;
  attachment?: PdfaAttachment;
}
