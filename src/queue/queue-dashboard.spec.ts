import { queueDashboardImports } from './queue-dashboard';

describe('queueDashboardImports', () => {
  afterEach(() => {
    delete process.env.ENABLE_DASHBOARDS;
    delete process.env.BULL_BOARD_PASSWORD;
  });

  it.each([
    [undefined, 'secret'],
    ['false', 'secret'],
    ['true', undefined],
    ['true', ''],
  ])('is off for enabled=%s and password=%s', (enabled, password) => {
    if (enabled !== undefined) process.env.ENABLE_DASHBOARDS = enabled;
    if (password !== undefined) process.env.BULL_BOARD_PASSWORD = password;

    expect(queueDashboardImports()).toEqual([]);
  });

  it('is on when enabled and a password is set', () => {
    process.env.ENABLE_DASHBOARDS = 'true';
    process.env.BULL_BOARD_PASSWORD = 'secret';

    expect(queueDashboardImports()).toHaveLength(1);
  });
});
