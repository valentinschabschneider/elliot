import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import configuration from '../pagedjs/pagedjs.configuration';
import { QueueModule } from '../queue/queue.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [ConfigModule.forRoot({ load: [configuration] }), QueueModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
