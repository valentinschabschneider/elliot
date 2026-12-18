import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Expose, Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsPositive,
  IsString,
} from 'class-validator';
import { IsHttpUrl } from '../../common/is-http-url.decorator';
import type {
  AttachmentRelationship,
  FacturxProfile,
  PdfaLevel,
} from '../../pdfa/pdfa-options.interface';
import {
  attachmentRelationships,
  facturxProfiles,
  pdfaLevels,
} from '../../pdfa/pdfa-options.interface';
import { PrintOutputType } from '../../whatever/print-output-type.enum';

export class CookieDto {
  constructor(cookieString?: string) {
    if (cookieString) {
      const parsed = CookieDto.parse(cookieString);
      Object.assign(this, parsed);
    }
  }

  private static parse(cookieStr: string): Partial<CookieDto> {
    const parts = cookieStr.split(';').map((p) => p.trim());
    const first = parts.shift();
    const [name, ...valueParts] = first?.split('=') ?? [];
    const parsed: Partial<CookieDto> = {
      name,
      value: valueParts.join('='),
    };

    for (const part of parts) {
      const [key, ...valueParts] = part.split('=');
      const value = valueParts.length ? valueParts.join('=') : true;

      switch (key.toLowerCase()) {
        case 'path':
          parsed.path = value as string;
          break;
        case 'domain':
          parsed.domain = value as string;
          break;
        case 'expires':
          parsed.expires = new Date(value as string);
          break;
        case 'max-age':
          parsed.maxAge = Number(value);
          break;
        case 'secure':
          parsed.secure = true;
          break;
        case 'httponly':
          parsed.httpOnly = true;
          break;
        case 'samesite':
          parsed.sameSite = value as 'Strict' | 'Lax' | 'None';
          break;
      }
    }

    return parsed;
  }

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({ description: 'Cookie name' })
  name?: string;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({ description: 'Cookie value' })
  value?: string;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({ description: 'Cookie path' })
  path?: string;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({ description: 'Cookie domain' })
  domain?: string;

  /** Where a cookie without a domain belongs to, can't be set by the caller. */
  url?: string;

  @IsOptional()
  @IsDate()
  @Transform(({ value }) => (value instanceof Date ? value : new Date(value)))
  @ApiPropertyOptional({ description: 'Expiration date of the cookie' })
  expires?: Date;

  @IsOptional()
  @IsNumber()
  @Transform(({ value }) => Number(value))
  @ApiPropertyOptional({ description: 'Max-Age in seconds' })
  maxAge?: number;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === true || value === 'true')
  @ApiPropertyOptional({ description: 'Indicates if the cookie is secure' })
  secure?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === true || value === 'true')
  @ApiPropertyOptional({ description: 'Indicates if the cookie is HttpOnly' })
  httpOnly?: boolean;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({
    description: 'SameSite policy',
    enum: ['Strict', 'Lax', 'None'],
  })
  sameSite?: 'Strict' | 'Lax' | 'None';
}

export class PrintDto {
  @ApiProperty({
    description: 'Type of the output.',
    required: true,
  })
  outputType: PrintOutputType;
  @ApiProperty({
    description: 'Http(s) url of the page to be printed.',
    required: false,
  })
  @IsOptional()
  @IsHttpUrl()
  url?: string;
  @IsArray()
  @IsHttpUrl({ each: true })
  @Transform(({ value }) =>
    Array.isArray(value) ? value : value === undefined ? [] : [value],
  )
  @IsOptional()
  @Expose({ name: 'additionalScript' })
  @ApiPropertyOptional({
    description: 'Http(s) urls of additional scripts to load.',
    default: [],
  })
  additionalScripts?: string[];
  @Type(() => Number)
  @IsOptional()
  @IsPositive()
  @ApiPropertyOptional({
    description: 'Timeout in milliseconds.',
    default: undefined,
  })
  timeout?: number;
  @Transform(({ value }) => value === 'true')
  @IsOptional()
  @ApiPropertyOptional({
    description: 'Inject the polyfill script.',
    default: true,
  })
  injectPolyfill: boolean = true;
  @Transform(({ value }) => value === 'true')
  @IsOptional()
  @ApiPropertyOptional({
    description:
      'Print without network access. Only works with HTML that contains everything it needs.',
    default: false,
  })
  offline: boolean = false;
  @IsObject()
  @Transform(({ value }) => {
    const headers: string[] = Array.isArray(value)
      ? value
      : value === undefined
        ? []
        : [value];

    return headers.reduce((acc, header) => {
      const [name, ...value] = header.split(':');
      return { ...acc, [name.trim()]: value.join(':').trim() };
    }, {});
  })
  @IsOptional()
  @Expose({ name: 'httpHeader' })
  @ApiPropertyOptional({
    description: 'HTTP header to pass through. Example: "test:true"',
    default: {},
  })
  httpHeaders?: Record<string, string>;
  @IsArray()
  @Transform(({ value }) => {
    const cookieStrings = Array.isArray(value)
      ? value
      : value === undefined
        ? []
        : [value];

    return cookieStrings.map((cookieStr) => new CookieDto(cookieStr));
  })
  @IsOptional()
  @Expose({ name: 'cookie' })
  @ApiPropertyOptional({
    description:
      'Cookies to pass through. Without a Domain they are sent to the host of the url. Example: "sessionId=abc123; Path=/; Domain=example.com; Expires=Wed, 21 Oct 2025 07:28:00 GMT; Max-Age=3600; Secure; HttpOnly; SameSite=Strict"',
    default: [],
  })
  cookies?: CookieDto[];
  @Type(() => Number)
  @IsOptional()
  @ApiPropertyOptional({
    description: 'Compress the output.',
    default: 0,
  })
  compressionLevel?: number = 0;
  @Transform(({ value }) => value === 'true')
  @IsOptional()
  @ApiPropertyOptional({
    description:
      'Add the structure of the document for screen readers. Set it to make sure that the PDF has tags, because the compression removes them, or turn it off for smaller files.',
    default: true,
  })
  tagged?: boolean;
  @IsIn(pdfaLevels)
  @IsOptional()
  @ApiPropertyOptional({
    description:
      'Create a PDF/A for archiving. A file can only be attached to 3b.',
    enum: pdfaLevels,
  })
  pdfa?: PdfaLevel;
  @IsIn(attachmentRelationships)
  @IsOptional()
  @ApiPropertyOptional({
    description:
      'What the attachment is to the PDF. Depends on the profile for Factur-X, otherwise Unspecified.',
    enum: attachmentRelationships,
  })
  attachmentRelationship?: AttachmentRelationship;
  @IsIn(facturxProfiles)
  @IsOptional()
  @ApiPropertyOptional({
    description:
      'Profile of the attached Factur-X or ZUGFeRD invoice. Is written to the metadata of the PDF.',
    enum: facturxProfiles,
  })
  facturxProfile?: FacturxProfile;
  @IsString()
  @IsOptional()
  @ApiPropertyOptional({
    description: 'Version of Factur-X in the metadata of the PDF.',
    default: '1.0',
  })
  facturxVersion?: string;
}
