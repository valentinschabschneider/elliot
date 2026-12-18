import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PrintOptions } from '../whatever/print-options.interface';
import { PrintOutputType } from '../whatever/print-output-type.enum';
import { assertOfflineInput } from './assert-offline-input';
import { PrintUrlCallbackOptionalDto } from './dto/print-url-callback-optional.dto';
import { scopeCookies } from './scope-cookies';

/** Checks a request and turns it into the options of a print. */
@Injectable()
export class PrintOptionsService {
  constructor(private readonly configService: ConfigService) {}

  create(
    {
      outputType,
      url,
      additionalScripts,
      timeout,
      injectPolyfill,
      httpHeaders,
      cookies,
      callbackUrl,
      compressionLevel,
      offline,
      tagged,
    }: PrintUrlCallbackOptionalDto,
    body: unknown,
  ): PrintOptions {
    // Without a body it is an empty object
    const html = typeof body === 'string' && body !== '' ? body : undefined;

    assertOfflineInput({ offline, url, additionalScripts });

    if (url === undefined && html === undefined) {
      throw new BadRequestException(
        'You have to set either url or html parameter.',
      );
    }

    if (url !== undefined && html !== undefined) {
      throw new BadRequestException(
        "You can't use both url and html parameters.",
      );
    }

    if (outputType === PrintOutputType.PDF) {
      compressionLevel ||= this.configService.get<number>('compressionLevel');

      if (tagged && compressionLevel > 0) {
        throw new BadRequestException(
          "You can't compress a tagged PDF, because the compression removes the tags.",
        );
      }
    }

    return {
      input: { url, html },
      outputType,
      additionalScripts,
      timeout,
      injectPolyfill,
      httpHeaders,
      cookies: scopeCookies(cookies, url),
      callbackUrl,
      compressionLevel,
      offline,
      tagged,
    };
  }
}
