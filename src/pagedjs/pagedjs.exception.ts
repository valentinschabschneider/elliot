import { InternalServerErrorException } from '@nestjs/common';

export class PagedJsException extends InternalServerErrorException {
  constructor(cause: Error) {
    super(cause.message, { cause, description: 'Internal Server Error' });
  }
}
