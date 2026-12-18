import { ExpressAdapter } from '@bull-board/express';
import { BullBoardModule } from '@bull-board/nestjs';
import { DynamicModule, Logger } from '@nestjs/common';
import { get } from 'env-var';
import * as basicAuth from 'express-basic-auth';

const logger = new Logger('QueueDashboard');

export function queueDashboardImports(): DynamicModule[] {
  if (get('ENABLE_DASHBOARDS').asString() !== 'true') return [];

  const password = get('BULL_BOARD_PASSWORD').asString();

  if (!password) {
    logger.warn('Queue dashboard is disabled, BULL_BOARD_PASSWORD is not set.');

    return [];
  }

  return [
    BullBoardModule.forRoot({
      route: '/bull-board',
      adapter: ExpressAdapter,
      middleware: basicAuth({
        challenge: true,
        users: { admin: password },
      }),
    }),
  ];
}
