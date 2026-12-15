import { Inject, Injectable } from '@nestjs/common';
import { eq, subscriptionPlans, type Database } from '@aiem/database';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

@Injectable()
export class PublicService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async listPlans() {
    const rows = await this.db
      .select({
        code: subscriptionPlans.code,
        name: subscriptionPlans.name,
        description: subscriptionPlans.description,
        monthlyPriceCents: subscriptionPlans.monthlyPriceCents,
        limits: subscriptionPlans.limitsJson,
      })
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.isActive, true))
      .orderBy(subscriptionPlans.monthlyPriceCents);

    return { items: rows };
  }
}
