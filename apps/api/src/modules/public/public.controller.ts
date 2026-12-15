import { Controller, Get } from '@nestjs/common';
import { PublicService } from './public.service';

@Controller('api/v1/public')
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  @Get('plans')
  plans() {
    return this.publicService.listPlans();
  }
}
