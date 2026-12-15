import { Inject, Injectable } from '@nestjs/common';
import {
  eq,
  inArray,
  platformSettings,
  user as userTable,
  type Database,
} from '@aiem/database';
import type { AdminContext } from '@aiem/types';
import type { UpdatePlatformSettingsInput } from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import { AdminAuditService } from './admin-audit.service';

export interface PlatformSettingItem {
  key: string;
  category: string;
  value: Record<string, unknown>;
  updatedAt: string | null;
  updatedByEmail: string | null;
}

@Injectable()
export class AdminSettingsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AdminAuditService,
  ) {}

  async list(): Promise<{ items: PlatformSettingItem[] }> {
    const rows = await this.db
      .select({
        key: platformSettings.key,
        category: platformSettings.category,
        valueJson: platformSettings.valueJson,
        updatedAt: platformSettings.updatedAt,
        updatedByEmail: userTable.email,
      })
      .from(platformSettings)
      .leftJoin(
        userTable,
        eq(platformSettings.updatedByUserId, userTable.id),
      )
      .orderBy(platformSettings.category, platformSettings.key);

    return {
      items: rows.map((row) => ({
        key: row.key,
        category: row.category,
        value: row.valueJson ?? {},
        updatedAt: row.updatedAt?.toISOString() ?? null,
        updatedByEmail: row.updatedByEmail ?? null,
      })),
    };
  }

  async update(params: {
    input: UpdatePlatformSettingsInput;
    admin: AdminContext;
    ipAddress?: string;
  }) {
    const { input, admin, ipAddress } = params;
    const keys = input.settings.map((setting) => setting.key);

    const existing = await this.db
      .select({
        key: platformSettings.key,
        valueJson: platformSettings.valueJson,
      })
      .from(platformSettings)
      .where(inArray(platformSettings.key, keys));
    const previousByKey = new Map(existing.map((row) => [row.key, row.valueJson]));

    const now = new Date();
    for (const setting of input.settings) {
      await this.db
        .insert(platformSettings)
        .values({
          key: setting.key,
          category: setting.category,
          valueJson: setting.value,
          updatedByUserId: admin.userId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: platformSettings.key,
          set: {
            category: setting.category,
            valueJson: setting.value,
            updatedByUserId: admin.userId,
            updatedAt: now,
          },
        });
    }

    await this.audit.record({
      actor: admin,
      action: 'platform.settings.updated',
      resourceType: 'platform_setting',
      resourceId: keys.join(',') || 'batch',
      ipAddress,
      metadata: {
        changes: input.settings.map((setting) => ({
          key: setting.key,
          previous: previousByKey.get(setting.key) ?? null,
          next: setting.value,
        })),
      },
    });

    return { updated: input.settings.length };
  }
}
