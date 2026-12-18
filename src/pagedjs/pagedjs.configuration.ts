import { get } from 'env-var';

export default () => {
  return {
    browserEndpoint: get('BROWSERLESS_ENDPOINT').asString(),
    // Only used for the local browser, not for Browserless
    browserConcurrency: get('BROWSER_CONCURRENCY').default(5).asIntPositive(),
    chromiumSandbox: get('CHROMIUM_SANDBOX').default('true').asBool(),
    maxTimeout: get('MAX_TIMEOUT')
      .default(10 * 1000)
      .asIntPositive(),
    debug: get('DEBUG').default('false').asBool(),
    additionalScripts: get('ADDITIONAL_SCRIPTS')
      .default('[]')
      .asJsonArray() as string[],
    httpHeaders: get('HTTP_HEADERS').default('{}').asJsonObject() as Record<
      string,
      string
    >,
  };
};
