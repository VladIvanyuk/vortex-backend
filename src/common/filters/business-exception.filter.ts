import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { STATUS_CODES } from 'node:http';
import {
  BusinessError,
  type BusinessErrorKind,
} from '../errors/business.error';

const statuses = {
  invalidInput: HttpStatus.BAD_REQUEST,
  unauthenticated: HttpStatus.UNAUTHORIZED,
  forbidden: HttpStatus.FORBIDDEN,
  conflict: HttpStatus.CONFLICT,
} satisfies Record<BusinessErrorKind, HttpStatus>;

@Catch(BusinessError)
export class BusinessExceptionFilter implements ExceptionFilter<BusinessError> {
  catch(exception: BusinessError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const statusCode = statuses[exception.kind];
    response.status(statusCode).json({
      statusCode,
      code: exception.code,
      message: exception.message,
      error: STATUS_CODES[statusCode],
    });
  }
}
