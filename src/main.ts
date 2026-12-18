import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import bodyParser from 'body-parser';

import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';
import { getMaxHtmlSize } from './common/html-size';
import { isRedisConfigured } from './queue/redis';

const logger = new Logger('AuthConfiguration');

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    cors: {
      origin: '*',
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
      preflightContinue: false,
      optionsSuccessStatus: 204,
    },
    rawBody: true,
  });

  if (process.env.ENABLE_DASHBOARDS === 'true') {
    if (process.env.NODE_ENV === 'production')
      logger.warn('Dashboards are enabled in production!');

    const config = new DocumentBuilder()
      .setTitle('Elliot example')
      .setDescription('The elliot API description')
      .setVersion(process.env.npm_package_version)
      .addApiKey({ type: 'apiKey', name: 'X-API-KEY', in: 'header' }, 'Api key')
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api', app, document);
  }

  app.use(bodyParser.text({ type: 'text/html', limit: getMaxHtmlSize() }));

  if (!isRedisConfigured())
    logger.log(
      'Redis is not configured. Jobs of print/soon are kept in memory, they are lost on a restart and only work with a single instance.',
    );

  // Closes the browser and the queues
  app.enableShutdownHooks();

  await app.listen(parseInt(process.env.PORT, 10) || 3000);
}
bootstrap();
