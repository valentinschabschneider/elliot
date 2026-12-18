import { get } from 'env-var';

/**
 * Largest HTML document that can be sent in a request body.
 *
 * Checked here because the body parser treats a value it can't read as "no limit".
 */
export function getMaxHtmlSize(): string {
  const size = get('MAX_HTML_SIZE').default('10mb').asString().trim();

  if (!/^\d+(\.\d+)?\s*(b|kb|mb|gb)?$/i.test(size)) {
    throw new Error(
      `MAX_HTML_SIZE has to be a size like "500kb" or "10mb", got "${size}".`,
    );
  }

  return size;
}

/** The same limit as a number of bytes. */
export function getMaxHtmlBytes(): number {
  const [, value, unit = 'b'] = getMaxHtmlSize().match(/^([\d.]+)\s*(\w+)?$/);

  return Math.floor(
    Number(value) * 1024 ** ['b', 'kb', 'mb', 'gb'].indexOf(unit.toLowerCase()),
  );
}
