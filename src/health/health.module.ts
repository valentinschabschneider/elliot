import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import configuration from '../pagedjs/pagedjs.configuration';
import { PagedjsModule } from '../pagedjs/pagedjs.module';
import { QueueModule } from '../queue/queue.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [
    ConfigModule.forRoot({ load: [configuration] }),
    PagedjsModule,
    QueueModule,
  ],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
