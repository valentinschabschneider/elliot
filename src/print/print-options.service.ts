import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PdfaOptions } from '../pdfa/pdfa-options.interface';
import { PrintOptions } from '../whatever/print-options.interface';
import { PrintOutputType } from '../whatever/print-output-type.enum';
import { assertOfflineInput } from './assert-offline-input';
import { PrintDto } from './dto/print.dto';
import { PrintUrlCallbackOptionalDto } from './dto/print-url-callback-optional.dto';
import { PrintBody, PrintFiles } from './print-body';
import { scopeCookies } from './scope-cookies';

// What ZUGFeRD requires, these profiles don't contain the whole invoice
const incompleteProfiles = ['MINIMUM', 'BASIC WL'];
const facturxNames = ['factur-x.xml', 'xrechnung.xml'];

/** Checks a request and turns it into the options of a print. */
@Injectable()
export class PrintOptionsService {
  constructor(private readonly configService: ConfigService) {}

  create(
    dto: PrintUrlCallbackOptionalDto,
    body: PrintBody,
    files?: PrintFiles,
  ): PrintOptions {
    const {
      outputType,
      url,
      additionalScripts,
      timeout,
      injectPolyfill,
      httpHeaders,
      cookies,
      callbackUrl,
      offline,
      tagged,
    } = dto;
    let { compressionLevel } = dto;
    const html = this.getHtml(body, files);
    const pdfa = this.getPdfa(dto, body, files);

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
      pdfa,
    };
  }

  private getHtml(body: PrintBody, files?: PrintFiles): string | undefined {
    const html =
      typeof body === 'string'
        ? body
        : (body?.html ?? files?.html?.[0].buffer.toString());

    return typeof html === 'string' && html !== '' ? html : undefined;
  }

  private getPdfa(
    {
      outputType,
      tagged,
      pdfa: level,
      attachmentRelationship,
      facturxProfile,
      facturxVersion = '1.0',
    }: PrintDto,
    body: PrintBody,
    files?: PrintFiles,
  ): PdfaOptions | undefined {
    const file = files?.attachment?.[0];

    if (typeof body === 'object' && body?.attachment !== undefined) {
      throw new BadRequestException('The attachment has to be a file.');
    }

    if (file && level !== '3b') {
      throw new BadRequestException('An attachment needs pdfa=3b.');
    }

    if (!file && (attachmentRelationship || facturxProfile)) {
      throw new BadRequestException('The attachment is missing.');
    }

    if (!level) return;

    if (outputType !== PrintOutputType.PDF) {
      throw new BadRequestException('Only a PDF can be a PDF/A.');
    }

    if (tagged) {
      throw new BadRequestException(
        "A PDF/A can't be tagged, because the conversion removes the tags.",
      );
    }

    if (!file) return { level };

    if (facturxProfile && !facturxNames.includes(file.originalname)) {
      throw new BadRequestException(
        `The file of a Factur-X invoice has to be called ${facturxNames.join(' or ')}.`,
      );
    }

    return {
      level,
      attachment: {
        name: file.originalname,
        mimeType: facturxProfile ? 'text/xml' : file.mimetype,
        content: file.buffer.toString('base64'),
        relationship:
          attachmentRelationship ??
          (!facturxProfile
            ? 'Unspecified'
            : incompleteProfiles.includes(facturxProfile)
              ? 'Data'
              : 'Alternative'),
        facturx: facturxProfile && {
          profile: facturxProfile,
          version: facturxVersion,
        },
      },
    };
  }
}
