import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { getBinPath } from 'compress-pdf';
import { Compression } from '../whatever/compression-levels';
import { PdfaLevel } from './pdfa-options.interface';

// Embeds the sRGB profile that comes with Ghostscript. compress-pdf can also
// create PDF/A files, but the profile in them is empty, so they are not valid.
const definition = `
/dir currentuserparams /ICCProfilesDir get def
/name (default_rgb.icc) def
/path dir length name length add string def
path 0 dir putinterval
path dir length name putinterval
[ /_objdef {icc} /type /stream /OBJ pdfmark
[ {icc} << /N 3 >> /PUT pdfmark
[ {icc} path (r) file /PUT pdfmark
[ /_objdef {intent} /type /dict /OBJ pdfmark
[ {intent} <<
  /Type /OutputIntent
  /S /GTS_PDFA1
  /DestOutputProfile {icc}
  /OutputConditionIdentifier (sRGB)
>> /PUT pdfmark
[ {Catalog} << /OutputIntents [ {intent} ] >> /PUT pdfmark
`;

// Ghostscript would turn PNG images into JPEG otherwise
const lossless = [
  '-dAutoFilterColorImages=false',
  '-dColorImageFilter=/FlateEncode',
  '-dAutoFilterGrayImages=false',
  '-dGrayImageFilter=/FlateEncode',
];

/** Converts the content of a PDF to PDF/A, and compresses it if needed. */
export async function runGhostscript(
  file: Uint8Array,
  level: PdfaLevel,
  compression?: Compression,
): Promise<Buffer> {
  const directory = await mkdtemp(join(tmpdir(), 'elliot-pdfa-'));
  const input = join(directory, 'input.pdf');
  const output = join(directory, 'output.pdf');

  try {
    await writeFile(input, file);
    await promisify(execFile)(getBinPath(process.platform), [
      '-q',
      '-dNOPAUSE',
      '-dBATCH',
      '-dSAFER',
      '-sDEVICE=pdfwrite',
      '-dCompatibilityLevel=1.7',
      `-dPDFA=${level[0]}`,
      // Leaves out what PDF/A does not allow
      '-dPDFACompatibilityPolicy=1',
      '-sColorConversionStrategy=RGB',
      '-sBlendConversionStrategy=Simple',
      '-dAutoRotatePages=/None',
      ...(compression
        ? [
            `-dPDFSETTINGS=/${compression.resolution}`,
            ...['Color', 'Gray', 'Mono'].map(
              (type) => `-d${type}ImageResolution=${compression.imageQuality}`,
            ),
          ]
        : lossless),
      `-sOutputFile=${output}`,
      '-c',
      definition,
      '-f',
      input,
    ]);

    return await readFile(output);
  } catch (error) {
    // The reason is in the output, the message only contains the command
    error.stack += `\n${error.stdout ?? ''}`;

    throw new Error('Ghostscript could not convert the PDF to PDF/A', {
      cause: error,
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
