import { SetMetadata } from '@nestjs/common';

export const SKIP_SESSION_REFRESH = Symbol('skipSessionRefresh');

export function SkipSessionRefresh(): MethodDecorator {
  return SetMetadata(SKIP_SESSION_REFRESH, true);
}
