import { PdfaLevel } from './pdfa-options.interface';

export interface XmpMetadata {
  level: PdfaLevel;
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  createdAt: Date;
  modifiedAt: Date;
  facturx?: { fileName: string; profile: string; version: string };
}

const escapeXml = (value: string) =>
  value
    // Not allowed in XML, not even escaped
    .replace(
      /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu,
      '',
    )
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const element = (name: string, value?: string) =>
  value ? `<${name}>${escapeXml(value)}</${name}>` : '';

const translated = (name: string, value?: string) =>
  value
    ? `<${name}><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(value)}</rdf:li></rdf:Alt></${name}>`
    : '';

const FACTURX_NAMESPACE =
  'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#';

const facturxProperties = {
  DocumentFileName: 'The name of the embedded XML document',
  DocumentType: 'The type of the hybrid document in capital letters',
  Version: 'The actual version of the standard applying to the XML document',
  ConformanceLevel: 'The conformance level of the embedded XML document',
};

/** PDF/A only allows properties it knows or that are described in the file. */
const describeFacturx = () => `
    <rdf:Description rdf:about=""
        xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"
        xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#"
        xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
      <pdfaExtension:schemas>
        <rdf:Bag>
          <rdf:li rdf:parseType="Resource">
            <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
            <pdfaSchema:namespaceURI>${FACTURX_NAMESPACE}</pdfaSchema:namespaceURI>
            <pdfaSchema:prefix>fx</pdfaSchema:prefix>
            <pdfaSchema:property>
              <rdf:Seq>${Object.entries(facturxProperties)
                .map(
                  ([name, description]) => `
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>${name}</pdfaProperty:name>
                  <pdfaProperty:valueType>Text</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>${description}</pdfaProperty:description>
                </rdf:li>`,
                )
                .join('')}
              </rdf:Seq>
            </pdfaSchema:property>
          </rdf:li>
        </rdf:Bag>
      </pdfaExtension:schemas>
    </rdf:Description>`;

/** Creates the XML metadata that marks a PDF as PDF/A. */
export function createXmp({
  level,
  title,
  author,
  subject,
  keywords,
  creator,
  producer,
  createdAt,
  modifiedAt,
  facturx,
}: XmpMetadata): string {
  const [part, conformance] = level.toUpperCase();

  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
        xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"
        xmlns:dc="http://purl.org/dc/elements/1.1/"
        xmlns:pdf="http://ns.adobe.com/pdf/1.3/"
        xmlns:xmp="http://ns.adobe.com/xap/1.0/">
      <pdfaid:part>${part}</pdfaid:part>
      <pdfaid:conformance>${conformance}</pdfaid:conformance>
      <dc:format>application/pdf</dc:format>
      ${translated('dc:title', title)}
      ${author ? `<dc:creator><rdf:Seq>${element('rdf:li', author)}</rdf:Seq></dc:creator>` : ''}
      ${translated('dc:description', subject)}
      ${element('pdf:Keywords', keywords)}
      ${element('pdf:Producer', producer)}
      ${element('xmp:CreatorTool', creator)}
      ${element('xmp:CreateDate', createdAt.toISOString())}
      ${element('xmp:ModifyDate', modifiedAt.toISOString())}
    </rdf:Description>${
      facturx
        ? `${describeFacturx()}
    <rdf:Description rdf:about="" xmlns:fx="${FACTURX_NAMESPACE}">
      <fx:DocumentType>INVOICE</fx:DocumentType>
      ${element('fx:DocumentFileName', facturx.fileName)}
      ${element('fx:Version', facturx.version)}
      ${element('fx:ConformanceLevel', facturx.profile)}
    </rdf:Description>`
        : ''
    }
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`.replace(/^\s*\n/gm, '');
}
