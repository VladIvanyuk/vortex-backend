import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE = Symbol('publicRoute');

export function Public(): MethodDecorator {
  return SetMetadata(PUBLIC_ROUTE, true);
}
