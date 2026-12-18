import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class HealthDto {
  @ApiProperty({ enum: ['ok', 'error'] })
  status: 'ok' | 'error';
  @ApiProperty({
    description: 'Browserless, or the local Chromium if it is not configured.',
    enum: ['up', 'down'],
  })
  browser: 'up' | 'down';
  @ApiPropertyOptional({
    description: 'Missing if REDIS_URL is not set.',
    enum: ['up', 'down'],
  })
  redis?: 'up' | 'down';
}
