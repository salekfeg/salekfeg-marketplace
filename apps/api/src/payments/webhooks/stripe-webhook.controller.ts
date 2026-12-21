import {
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { StripeWebhookService } from './stripe-webhook.service.js';

// Stripe calls these from its own servers. There is no login: the signature is the proof.
// They are not rate limited, because Stripe retries and a limit could drop a real payment.
@Controller('webhooks/stripe')
@SkipThrottle()
export class StripeWebhookController {
  constructor(private readonly webhooks: StripeWebhookService) {}

  // Events about our own account: payments, refunds, disputes.
  @Post()
  @HttpCode(200)
  platform(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string,
  ) {
    return this.webhooks.receive(req.rawBody, signature, 'platform');
  }

  // Events about restaurants' connected accounts.
  @Post('connect')
  @HttpCode(200)
  connect(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string,
  ) {
    return this.webhooks.receive(req.rawBody, signature, 'connect');
  }
}
