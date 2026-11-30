import {
  Controller,
  Headers,
  HttpCode,
  Inject,
  Module,
  Post,
  type RawBodyRequest,
  Req,
  Res,
} from '@nestjs/common';
import { Public } from '@vetos/auth/nest';
import type { JsonLogger } from '@vetos/utils/server';
import type { Request, Response } from 'express';
import type { PaymentEvent, PaymentGatewayPort } from '../../adapters/payments';
import { LOGGER, PAYMENTS } from '../../common/tokens';
import { BillingModule } from '../billing/billing.module';
import { BillingService } from '../billing/billing.service';

/** Provider callbacks. @Public because the signature over the raw body is the credential. */
@Public()
@Controller('webhooks')
export class PaymentsWebhookController {
  constructor(
    @Inject(PAYMENTS) private readonly gateway: PaymentGatewayPort,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(LOGGER) private readonly logger: JsonLogger,
  ) {}

  @Post('payments')
  @HttpCode(200)
  async receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ received: boolean }> {
    let event: PaymentEvent | null;
    try {
      event = this.gateway.parseWebhook(req.rawBody ?? Buffer.alloc(0), signature ?? '');
    } catch {
      this.logger.warn('webhook.rejected', { provider: this.gateway.provider });
      res.status(400);
      return { received: false };
    }
    if (event) {
      const isNew = await this.billing.applyProviderEvent(this.gateway.provider, event);
      this.logger.info('payment.webhook', { eventId: event.id, invoiceId: event.invoiceId, isNew });
    }
    return { received: true };
  }
}

@Module({ imports: [BillingModule], controllers: [PaymentsWebhookController] })
export class PaymentsModule {}
