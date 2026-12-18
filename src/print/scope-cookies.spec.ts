import { CookieDto } from './dto/print.dto';
import { scopeCookies } from './scope-cookies';

describe('scopeCookies', () => {
  it('keeps cookies with a domain', () => {
    const cookies = [new CookieDto('session=abc; Domain=example.com')];

    expect(scopeCookies(cookies, 'https://other.com/page')).toEqual(cookies);
    expect(scopeCookies(cookies)).toEqual(cookies);
  });

  it('uses the host of the url for cookies without a domain', () => {
    expect(
      scopeCookies(
        [new CookieDto('session=abc; Path=/')],
        'https://example.com:8443/invoices/1?a=b',
      ),
    ).toEqual([
      {
        name: 'session',
        value: 'abc',
        path: '/',
        url: 'https://example.com:8443/',
      },
    ]);
  });

  it.each([undefined, 'not a url'])('refuses them for the url %s', (url) => {
    expect(() => scopeCookies([new CookieDto('session=abc')], url)).toThrow(
      'The cookie "session" needs a Domain',
    );
  });

  it('works without cookies', () => {
    expect(scopeCookies(undefined)).toEqual([]);
  });
});
