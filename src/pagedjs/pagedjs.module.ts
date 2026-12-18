import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import configuration from '../pagedjs/pagedjs.configuration';
import {
  LAUNCH_BROWSER,
  LaunchBrowser,
  LocalBrowserService,
} from './local-browser.service';
import { PagedJsService } from './pagedjs.service';

const printerProvider = {
  provide: 'PRINTER',
  useFactory: async () => (await import('pagedjs-cli')).default,
};

const launchBrowserProvider = {
  provide: LAUNCH_BROWSER,
  useValue: (async (options) =>
    (await import('puppeteer')).default.launch(
      options,
    )) satisfies LaunchBrowser,
};

@Module({
  imports: [
    ConfigModule.forRoot({
      load: [configuration],
    }),
  ],
  providers: [
    printerProvider,
    launchBrowserProvider,
    LocalBrowserService,
    PagedJsService,
  ],
  exports: [PagedJsService, LocalBrowserService],
})
export class PagedjsModule {}
