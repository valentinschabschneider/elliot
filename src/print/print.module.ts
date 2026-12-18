import { Module } from '@nestjs/common';

import { ConfigModule } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { getMaxHtmlBytes } from '../common/html-size';
import { QueueModule } from '../queue/queue.module';
import { WhateverModule } from '../whatever/whatever.module';
import configuration from './collect.configuration';
import { CollectService } from './collect.service';
import { PrintOptionsService } from './print-options.service';
import { PrintNowController } from './print-now.controller';
import { PrintSoonController } from './print-soon.controller';

@Module({
  imports: [
    QueueModule,
    WhateverModule,
    MulterModule.registerAsync({
      useFactory: () => ({
        limits: { fieldSize: getMaxHtmlBytes(), fileSize: getMaxHtmlBytes() },
        defParamCharset: 'utf8',
      }),
    }),
    ConfigModule.forRoot({
      load: [configuration],
    }),
  ],
  providers: [CollectService, PrintOptionsService],
  controllers: [PrintNowController, PrintSoonController],
})
export class PrintModule {}
