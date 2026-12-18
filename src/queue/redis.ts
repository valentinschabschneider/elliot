import { get } from 'env-var';

/** Without Redis the jobs are kept in memory. */
export function isRedisConfigured(): boolean {
  return get('REDIS_URL').asUrlObject() !== undefined;
}
