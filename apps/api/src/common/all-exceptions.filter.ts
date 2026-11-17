import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

// Catches every error and returns one consistent, safe response shape.
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();

    let statusCode: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = 'Internal Server Error';
    let message: string | string[] =
      'Something went wrong. Please try again later.';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const body = exception.getResponse();
      error = exception.name;

      if (typeof body === 'string') {
        message = body;
      } else {
        const details = body as Record<string, unknown>;
        if (typeof details.error === 'string') {
          error = details.error;
        }
        if (Array.isArray(details.message)) {
          message = details.message.map(String);
        } else if (typeof details.message === 'string') {
          message = details.message;
        }
      }
    }

    // Real details stay in the server log only. Never send them to the caller.
    if (statusCode >= 500) {
      this.logger.error(
        `${request.method} ${request.path} failed with ${statusCode}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(statusCode).json({
      statusCode,
      error,
      message,
      path: request.path,
      timestamp: new Date().toISOString(),
    });
  }
}
