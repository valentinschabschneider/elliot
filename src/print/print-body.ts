import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';

/** The part of a file from multer that is used. */
interface File {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

/** An empty object without a body, the text fields with `multipart/form-data`. */
export type PrintBody = string | { html?: unknown; attachment?: unknown };
export type PrintFiles = { html?: File[]; attachment?: File[] };

/** Accepts HTML, alone or together with a file that gets attached to the PDF. */
export const AcceptPrintBody = () =>
  applyDecorators(
    UseInterceptors(
      FileFieldsInterceptor([
        { name: 'html', maxCount: 1 },
        { name: 'attachment', maxCount: 1 },
      ]),
    ),
    ApiConsumes('text/html', 'multipart/form-data'),
    ApiBody({ required: false }),
  );
