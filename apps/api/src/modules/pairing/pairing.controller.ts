import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { completePairingSchema } from '@aiem/validation';
import { type AuthenticatedRequest, parseWithZod } from '../../common/request.utils';
import { PairingService } from './pairing.service';

@Controller('api/v1/pairing')
export class PairingController {
  constructor(private readonly pairingService: PairingService) {}

  @Post('complete')
  @HttpCode(HttpStatus.OK)
  complete(@Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const input = parseWithZod(completePairingSchema, body);
    return this.pairingService.complete(input, req.ip ?? 'unknown');
  }
}
