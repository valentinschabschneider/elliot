import { isHttpUrl } from './is-http-url.decorator';

describe('isHttpUrl', () => {
  it.each(['https://example.com/a.js', 'http://elliot_app:3000/static/a.js'])(
    'accepts %s',
    (url) => expect(isHttpUrl(url)).toBe(true),
  );

  it.each([
    '/etc/hostname',
    '../.env',
    'C:\\\\a.js',
    'file:///etc/hostname',
    'data:text/javascript,1',
    'http://[/../../.env',
    undefined,
  ])('rejects %s', (url) => expect(isHttpUrl(url)).toBe(false));
});
