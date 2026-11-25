import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { applyRuleChangeSchema, ruleChangeSchema, type ApplyRuleChangeInput, type RuleChange } from '@maxi/shared';
import type { Request } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PricingService } from './pricing.service';

@Controller('pricing')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get('rules')
  rules() {
    return this.pricing.listRules();
  }

  @Get('history')
  history() {
    return this.pricing.history();
  }

  @HttpCode(200)
  @Post('rules/preview')
  preview(@Body(new ZodValidationPipe(ruleChangeSchema)) body: RuleChange) {
    return this.pricing.preview(body);
  }

  @HttpCode(200)
  @Post('rules/apply')
  apply(@Body(new ZodValidationPipe(applyRuleChangeSchema)) body: ApplyRuleChangeInput, @Req() req: Request) {
    return this.pricing.apply(body, req.ip);
  }
}
