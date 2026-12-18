/** The address without the token and the password, it ends up in errors and logs. */
export function hideSecrets(endpoint: string): string {
  if (!URL.canParse(endpoint)) return 'an invalid address';

  const { protocol, host, pathname } = new URL(endpoint);

  return `${protocol}//${host}${pathname}`;
}

const REASONS = [
  [/ECONNREFUSED|ECONNRESET|socket hang up/, 'nothing answers there'],
  [/ENOTFOUND|EAI_AGAIN/, 'the host does not exist'],
  [/ETIMEDOUT|EHOSTUNREACH|ENETUNREACH/, 'the host does not answer'],
  [/response: 40[13]/, 'the token is missing or wrong'],
  [/response: 404/, 'the path does not exist'],
  [/response: 429/, 'all of its sessions are in use'],
] as const;

/** Explains why there is no browser to print with. */
export function describeBrowserError(
  endpoint: string | undefined,
  message: string,
): string {
  if (!endpoint) {
    return `Could not start a browser, set BROWSERLESS_ENDPOINT to use Browserless: ${message}`;
  }

  // Some messages contain the whole address
  const details = message.replaceAll(endpoint, hideSecrets(endpoint));
  const reason = REASONS.find(([pattern]) => pattern.test(message))?.[1];

  return `Could not connect to Browserless at ${hideSecrets(endpoint)}: ${
    reason ? `${reason} (${details})` : details
  }`;
}
