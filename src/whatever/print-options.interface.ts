import { PdfaOptions } from '../pdfa/pdfa-options.interface';
import { CookieDto } from '../print/dto/print.dto';
import { PrintInput } from './print-input.interface';
import { PrintOutputType } from './print-output-type.enum';

export interface PrintOptions {
  input: PrintInput;
  outputType: PrintOutputType;
  additionalScripts: string[];
  timeout: number;
  injectPolyfill: boolean;
  httpHeaders: Record<string, string>;
  cookies: CookieDto[];
  callbackUrl?: string | undefined;
  compressionLevel: number;
  offline: boolean;
  tagged?: boolean;
  pdfa?: PdfaOptions;
}
