import { getMaxHtmlSize } from './html-size';

describe('getMaxHtmlSize', () => {
  afterEach(() => delete process.env.MAX_HTML_SIZE);

  it('defaults to 10mb', () => {
    expect(getMaxHtmlSize()).toBe('10mb');
  });

  it.each(['500kb', '1.5MB', '2048'])('accepts %s', (size) => {
    process.env.MAX_HTML_SIZE = size;

    expect(getMaxHtmlSize()).toBe(size);
  });

  it.each(['unlimited', '10 megabytes', '-1'])('rejects %s', (size) => {
    process.env.MAX_HTML_SIZE = size;

    expect(() => getMaxHtmlSize()).toThrow('MAX_HTML_SIZE');
  });
});
