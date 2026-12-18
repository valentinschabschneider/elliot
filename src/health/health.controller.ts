import { Controller, Get, Res } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';

import { HealthDto } from './health.dto';
import { HealthService } from './health.service';

@Controller('health')
@ApiTags('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOkResponse({ description: 'Everything is up.', type: HealthDto })
  @ApiServiceUnavailableResponse({
    description: 'Browserless or Redis is down.',
    type: HealthDto,
  })
  async check(
    @Res({ passthrough: true }) response: Response,
  ): Promise<HealthDto> {
    const health = await this.healthService.check();

    response.status(health.status === 'ok' ? 200 : 503);

    return health;
  }
}
