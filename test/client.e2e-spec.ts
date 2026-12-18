import { execFile } from 'child_process';
import { join } from 'path';
import { promisify } from 'util';

import { API_KEY, Elliot, redisDatabase } from './elliot';

describe('elliot-client', () => {
  const elliot = new Elliot({ REDIS_URL: redisDatabase(3) });

  beforeAll(() => elliot.start());
  afterAll(() => elliot.stop());

  it('works with the service', async () => {
    // In a process of its own, because Jest can't load its modules
    await promisify(execFile)(
      process.execPath,
      ['--test', join(__dirname, '../packages/client/test/service.ts')],
      {
        env: {
          ...process.env,
          ELLIOT_URL: elliot.url,
          ELLIOT_API_KEY: API_KEY,
        },
      },
    ).catch(({ stdout }) => {
      throw new Error(stdout);
    });
  });
});
