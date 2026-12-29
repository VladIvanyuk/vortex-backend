import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { HealthService, healthy, unavailable } from './health.service';

function responseSchema(example: typeof healthy | typeof unavailable) {
  return {
    type: 'object',
    required: ['status', 'database'],
    properties: {
      status: { type: 'string', enum: [example.status] },
      database: { type: 'string', enum: [example.database] },
    },
    example,
  };
}

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @Public()
  @ApiOkResponse({
    description: 'PostgreSQL доступен',
    schema: responseSchema(healthy),
  })
  @ApiServiceUnavailableResponse({
    description: 'PostgreSQL недоступен',
    schema: responseSchema(unavailable),
  })
  check() {
    return this.health.check();
  }
}
