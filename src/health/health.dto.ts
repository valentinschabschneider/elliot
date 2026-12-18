import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class HealthDto {
  @ApiProperty({ enum: ['ok', 'error'] })
  status: 'ok' | 'error';
  @ApiPropertyOptional({
    description: 'Missing if BROWSERLESS_ENDPOINT is not set.',
    enum: ['up', 'down'],
  })
  browser?: 'up' | 'down';
  @ApiPropertyOptional({
    description: 'Missing if REDIS_URL is not set.',
    enum: ['up', 'down'],
  })
  redis?: 'up' | 'down';
}
