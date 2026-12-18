import { HttpModule } from '@nestjs/axios';
import { BullModule, getQueueToken } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { WhateverModule } from '../whatever/whatever.module';
import { CallbackQueueConsumer } from './callback-queue.consumer';
import { MemoryQueue } from './memory-queue';
import { PrinterQueueConsumer } from './printer-queue.consumer';
import { PrinterQueueService } from './printer-queue.service';
import configuration from './queue.configuration';
import { isRedisConfigured } from './redis';

const useRedis = isRedisConfigured();

@Module({
  imports: [
    // Without queues it still connects the consumers to the ones in memory
    BullModule.registerQueue(
      ...(useRedis ? [{ name: 'printer' }, { name: 'callbacker' }] : []),
    ),
    WhateverModule,
    ConfigModule.forRoot({
      load: [configuration],
    }),
    HttpModule,
  ],
  providers: [
    ...(useRedis
      ? []
      : ['printer', 'callbacker'].map((name) => ({
          provide: getQueueToken(name),
          useFactory: () => new MemoryQueue(),
        }))),
    PrinterQueueService,
    PrinterQueueConsumer,
    CallbackQueueConsumer,
  ],
  exports: [PrinterQueueService],
})
export class QueueModule {}
