import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PagedjsModule } from '../pagedjs/pagedjs.module';
import { PreviewModule } from '../preview/preview.module';
import { PrintRunnerService } from './print-runner.service';
import { PrintServiceFactory } from './print.service.factory';
import configuration from './whatever.configuration';

@Module({
  imports: [
    PagedjsModule,
    PreviewModule,
    ConfigModule.forRoot({
      load: [configuration],
    }),
  ],
  providers: [PrintServiceFactory, PrintRunnerService],
  exports: [PrintServiceFactory, PrintRunnerService],
})
export class WhateverModule {}
