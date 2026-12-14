import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { createOrganizationSchema } from '@aiem/validation';
import { CurrentUserId, parseWithZod } from '../../common/request.utils';
import { SessionAuthGuard } from '../../common/tenant.guard';
import { OrganizationsService } from './organizations.service';

@Controller('api/v1/organizations')
@UseGuards(SessionAuthGuard)
export class OrganizationsController {
  constructor(private readonly orgsService: OrganizationsService) {}

  @Get()
  list(@CurrentUserId() userId: string) {
    return this.orgsService.listForUser(userId);
  }

  @Post()
  create(@CurrentUserId() userId: string, @Body() body: unknown) {
    const input = parseWithZod(createOrganizationSchema, body);
    return this.orgsService.createOrganization(userId, input);
  }
}
