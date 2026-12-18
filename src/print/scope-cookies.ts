import { BadRequestException } from '@nestjs/common';

import { CookieDto } from './dto/print.dto';

/**
 * The browser has to know where a cookie belongs to. Without a `Domain` this is
 * only the host of the printed page, the same as for cookies set by a server.
 */
export function scopeCookies(
  cookies: CookieDto[] = [],
  url?: string,
): CookieDto[] {
  return cookies.map((cookie) => {
    if (cookie.domain) return cookie;

    if (!URL.canParse(url)) {
      throw new BadRequestException(
        `The cookie "${cookie.name}" needs a Domain, because there is no url it could belong to.`,
      );
    }

    // Without the path of the page, the cookie would only be valid below it
    return Object.assign(new CookieDto(), cookie, {
      url: new URL('/', url).href,
    });
  });
}
