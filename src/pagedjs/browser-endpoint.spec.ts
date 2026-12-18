import { describeBrowserError } from './browser-endpoint';

describe('describeBrowserError', () => {
  const endpoint = 'wss://user:password@browser.test/chromium?token=secret';

  it.each([
    ['connect ECONNREFUSED 127.0.0.1:3000', 'nothing answers there'],
    ['getaddrinfo ENOTFOUND browser.test', 'the host does not exist'],
    ['Unexpected server response: 401', 'the token is missing or wrong'],
    ['Unexpected server response: 429', 'all of its sessions are in use'],
  ])('explains %s', (message, reason) => {
    expect(describeBrowserError(endpoint, message)).toBe(
      `Could not connect to Browserless at wss://browser.test/chromium: ${reason} (${message})`,
    );
  });

  it('does not contain the token or the password', () => {
    for (const message of [`Failed: ${endpoint}`, 'Other']) {
      expect(describeBrowserError(endpoint, message)).not.toMatch(
        /secret|password/,
      );
    }

    expect(describeBrowserError('secret', 'Invalid URL: secret')).not.toContain(
      'secret',
    );
  });

  it('mentions the setting if there is no address', () => {
    expect(describeBrowserError(undefined, 'No Chrome')).toContain(
      'BROWSERLESS_ENDPOINT',
    );
  });
});
