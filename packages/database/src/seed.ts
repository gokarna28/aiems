import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { createDatabase } from './client.js';
import {
  actionProposals,
  alerts,
  announcements,
  auditLogs,
  integrationRequestNotes,
  integrationRequests,
  inventoryLevels,
  member,
  orderItems,
  orders,
  organization,
  platformSettings,
  productVariants,
  products,
  stores,
  subscriptionPlans,
  subscriptions,
  supportTicketNotes,
  supportTickets,
  usageRecords,
  user,
} from './schema/index.js';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://aiem:aiem_dev_password@localhost:5432/aiem';

async function main() {
  const { db, pool } = createDatabase(DATABASE_URL);

  try {
    // 1. Seed default subscription plans
    const planConfigs = [
      {
        code: 'free' as const,
        name: 'Free Sandbox',
        description: 'Evaluation tier for 1 store and basic monitoring.',
        monthlyPriceCents: 0,
        limitsJson: {
          maxStores: 1,
          monthlyAiUnits: 100,
          monthlyApiRequests: 10_000,
          maxUsers: 2,
          storageMb: 250,
          features: ['dashboard', 'alerts', 'platform:woocommerce'],
        },
      },
      {
        code: 'starter' as const,
        name: 'Starter',
        description: 'For single-store merchants getting started with AIEM.',
        monthlyPriceCents: 4900,
        limitsJson: {
          maxStores: 1,
          monthlyAiUnits: 1000,
          monthlyApiRequests: 100_000,
          maxUsers: 3,
          storageMb: 1024,
          features: ['dashboard', 'alerts', 'daily_digest', 'platform:woocommerce'],
        },
      },
      {
        code: 'professional' as const,
        name: 'Professional',
        description: 'Inventory insights, growth recommendations, and approvals.',
        monthlyPriceCents: 14900,
        limitsJson: {
          maxStores: 3,
          monthlyAiUnits: 5000,
          monthlyApiRequests: 500_000,
          maxUsers: 10,
          storageMb: 5120,
          features: ['dashboard', 'alerts', 'daily_digest', 'approvals', 'ai_growth', 'platform:woocommerce'],
        },
      },
      {
        code: 'business' as const,
        name: 'Business',
        description: 'Multi-store analytics, expanded integrations, and higher limits.',
        monthlyPriceCents: 39900,
        limitsJson: {
          maxStores: 10,
          monthlyAiUnits: 25_000,
          monthlyApiRequests: 2_500_000,
          maxUsers: 25,
          storageMb: 20_480,
          features: ['dashboard', 'alerts', 'approvals', 'ai_growth', 'multi_store', 'priority_support', 'platform:woocommerce'],
        },
      },
      {
        code: 'enterprise' as const,
        name: 'Enterprise',
        description: 'Custom limits, governance, and dedicated integrations.',
        monthlyPriceCents: 99900,
        limitsJson: {
          maxStores: 50,
          monthlyAiUnits: 150_000,
          monthlyApiRequests: 15_000_000,
          maxUsers: 100,
          storageMb: 102_400,
          features: ['all', 'custom_sla', 'dedicated_onboarding'],
        },
      },
    ];

    for (const plan of planConfigs) {
      await db
        .insert(subscriptionPlans)
        .values(plan)
        .onConflictDoNothing({ target: subscriptionPlans.code });
    }

    // 2. Seed platform settings
    const defaultSettings = [
      {
        key: 'general.platform',
        category: 'general',
        valueJson: {
          platformName: 'EcomAssist',
          supportEmail: 'support@ecomassist.local',
          maintenanceMode: false,
        },
      },
      {
        key: 'platforms.supported',
        category: 'platforms',
        valueJson: {
          enabledPlatforms: ['woocommerce', 'shopify', 'laravel', 'nextjs', 'custom'],
          betaPlatforms: ['other'],
        },
      },
      {
        key: 'subscriptions.defaults',
        category: 'subscriptions',
        valueJson: {
          defaultPlanCode: 'starter',
          defaultTrialDays: 14,
          requireManualMerchantApproval: true,
        },
      },
      {
        key: 'limits.global',
        category: 'limits',
        valueJson: {
          maxWebhookPayloadKb: 512,
          defaultRateLimitPerMin: 120,
        },
      },
      {
        key: 'notifications.preferences',
        category: 'notifications',
        valueJson: {
          notifyAdminOnNewMerchant: true,
          notifyAdminOnUrgentTicket: true,
        },
      },
      {
        key: 'security.policies',
        category: 'security',
        valueJson: {
          enforceAdminSessionHours: 12,
          disallowPublicAdminSignup: true,
        },
      },
      {
        key: 'admin.preferences',
        category: 'admin',
        valueJson: {
          defaultPageSize: 20,
          showDemoTelemetryBanner: true,
        },
      },
    ];

    for (const s of defaultSettings) {
      await db
        .insert(platformSettings)
        .values(s)
        .onConflictDoNothing({ target: platformSettings.key });
    }

    // 3. Promote primary existing user (or ADMIN_SEED_EMAIL) to super_admin
    const targetAdminEmail = process.env.ADMIN_SEED_EMAIL ?? 'gokarnachy28@gmail.com';
    const existingUsers = await db.select().from(user);
    let adminUserId: string | null = null;

    const matched = existingUsers.find((u) => u.email === targetAdminEmail) ?? existingUsers[0];
    if (matched) {
      await db
        .update(user)
        .set({ platformRole: 'super_admin', adminStatus: 'active' })
        .where(eq(user.id, matched.id));
      adminUserId = matched.id;
      console.log(`Promoted ${matched.email} to super_admin.`);
    }

    // 4. Seed sample merchant organizations, stores, requests, tickets, and demo usage if fewer than 2 orgs exist
    const orgCountResult = await db.select({ count: sql<number>`count(*)::int` }).from(organization);
    const currentOrgCount = orgCountResult[0]?.count ?? 0;

    if (currentOrgCount < 2) {
      const plans = await db.select().from(subscriptionPlans);
      const starterPlan = plans.find((p) => p.code === 'starter') ?? plans[0]!;
      const proPlan = plans.find((p) => p.code === 'professional') ?? plans[0]!;
      const bizPlan = plans.find((p) => p.code === 'business') ?? plans[0]!;

      const sampleMerchants = [
        {
          id: 'org_nordic_gear',
          name: 'Nordic Outdoor Gear',
          slug: 'nordic-outdoor-gear',
          registrationStatus: 'active' as const,
          businessEmail: 'ops@nordicgear.example.com',
          websiteUrl: 'https://nordicgear.example.com',
          country: 'NO',
          planId: proPlan.id,
          subStatus: 'active' as const,
          store: {
            name: 'Nordic Gear EU',
            platform: 'woocommerce' as const,
            domain: 'shop.nordicgear.example.com',
            currency: 'EUR',
            status: 'connected' as const,
            lastErrorMessage: null,
          },
        },
        {
          id: 'org_velvet_roast',
          name: 'Velvet Roast Coffee',
          slug: 'velvet-roast-coffee',
          registrationStatus: 'pending' as const,
          businessEmail: 'founders@velvetroast.example.com',
          websiteUrl: 'https://velvetroast.example.com',
          country: 'US',
          planId: starterPlan.id,
          subStatus: 'trial' as const,
          store: {
            name: 'Velvet Roast US',
            platform: 'shopify' as const,
            domain: 'velvetroast.myshopify.com',
            currency: 'USD',
            status: 'pending' as const,
            lastErrorMessage: null,
          },
        },
        {
          id: 'org_urban_thread',
          name: 'Urban Thread Apparel',
          slug: 'urban-thread-apparel',
          registrationStatus: 'suspended' as const,
          businessEmail: 'tech@urbanthread.example.com',
          websiteUrl: 'https://urbanthread.example.com',
          country: 'GB',
          planId: bizPlan.id,
          subStatus: 'expired' as const,
          store: {
            name: 'Urban Thread UK',
            platform: 'laravel' as const,
            domain: 'store.urbanthread.example.com',
            currency: 'GBP',
            status: 'error' as const,
            lastErrorMessage: 'Webhook endpoint returned HTTP 502 during reconciliation',
          },
        },
      ];

      for (const m of sampleMerchants) {
        const ownerId = `usr_${m.id}`;
        await db
          .insert(user)
          .values({
            id: ownerId,
            name: `${m.name} Owner`,
            email: m.businessEmail,
            emailVerified: true,
            platformRole: 'none',
          })
          .onConflictDoNothing({ target: user.email });

        await db
          .insert(organization)
          .values({
            id: m.id,
            name: m.name,
            slug: m.slug,
            registrationStatus: m.registrationStatus,
            businessEmail: m.businessEmail,
            websiteUrl: m.websiteUrl,
            country: m.country,
            reviewedByUserId: m.registrationStatus !== 'pending' ? adminUserId : null,
            reviewedAt: m.registrationStatus !== 'pending' ? new Date() : null,
          })
          .onConflictDoNothing({ target: organization.id });

        await db
          .insert(member)
          .values({
            id: `mem_${m.id}`,
            organizationId: m.id,
            userId: ownerId,
            role: 'owner',
          })
          .onConflictDoNothing({ target: member.id });

        const storeId = randomUUID();
        const existingStores = await db
          .select()
          .from(stores)
          .where(eq(stores.organizationId, m.id));

        let activeStoreId = existingStores[0]?.id;
        if (!activeStoreId) {
          await db.insert(stores).values({
            id: storeId,
            organizationId: m.id,
            name: m.store.name,
            platform: m.store.platform,
            domain: m.store.domain,
            normalizedDomain: m.store.domain.toLowerCase(),
            currency: m.store.currency,
            timezone: 'UTC',
            status: m.store.status,
            lastErrorMessage: m.store.lastErrorMessage,
            lastSyncedAt: m.store.status === 'connected' ? new Date() : null,
            integratedAt: m.store.status === 'connected' ? new Date() : null,
            capabilities: {
              readProducts: true,
              readOrders: true,
              readInventory: true,
              readCustomers: false,
              writeDiscounts: false,
              writeInventory: false,
              writeOrders: false,
              webhooks: true,
            },
          });
          activeStoreId = storeId;
        }

        const now = new Date();
        const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
        await db.insert(subscriptions).values({
          organizationId: m.id,
          planId: m.planId,
          status: m.subStatus,
          trialEndsAt: m.subStatus === 'trial' ? nextMonth : null,
          currentPeriodStart: now,
          currentPeriodEnd: nextMonth,
        });

        await db.insert(usageRecords).values({
          organizationId: m.id,
          storeId: activeStoreId,
          periodDate: now,
          apiRequests: m.registrationStatus === 'active' ? 42_500 : 3_200,
          aiRequests: m.registrationStatus === 'active' ? 680 : 40,
          aiTokens: m.registrationStatus === 'active' ? 245_000 : 12_500,
          workerJobs: m.registrationStatus === 'active' ? 1_900 : 120,
          webhookEvents: m.registrationStatus === 'active' ? 8_400 : 210,
          storageBytes: 18_500_000,
          isDemo: true,
        });

        // Demo commerce data for the merchant dashboard (products, orders, alerts, proposals)
        const existingProducts = await db
          .select({ id: products.id })
          .from(products)
          .where(eq(products.storeId, activeStoreId))
          .limit(1);

        if (existingProducts.length === 0) {
          const demoCatalog = [
            { title: 'Trail Jacket', sku: 'TJ-001', priceCents: 12900, stock: 4 },
            { title: 'Wool Socks', sku: 'WS-010', priceCents: 1800, stock: 86 },
            { title: 'Trail Backpack 30L', sku: 'TB-030', priceCents: 9900, stock: 12 },
            { title: 'Insulated Bottle', sku: 'IB-005', priceCents: 3200, stock: 3 },
          ];
          const createdCatalog: Array<{
            productId: string;
            variantId: string;
            sku: string;
            title: string;
            priceCents: number;
          }> = [];

          for (const [index, item] of demoCatalog.entries()) {
            const externalId = `${m.slug}-product-${index + 1}`;
            const [product] = await db
              .insert(products)
              .values({
                organizationId: m.id,
                storeId: activeStoreId,
                externalId,
                sku: item.sku,
                title: item.title,
                status: 'active',
                priceCents: item.priceCents,
                currency: m.store.currency,
              })
              .returning();
            const [variant] = await db
              .insert(productVariants)
              .values({
                organizationId: m.id,
                storeId: activeStoreId,
                productId: product!.id,
                externalId: `${externalId}-v1`,
                sku: item.sku,
                title: item.title,
                priceCents: item.priceCents,
              })
              .returning();
            await db.insert(inventoryLevels).values({
              organizationId: m.id,
              storeId: activeStoreId,
              variantId: variant!.id,
              locationName: 'default',
              availableQty: item.stock,
            });
            createdCatalog.push({
              productId: product!.id,
              variantId: variant!.id,
              sku: item.sku,
              title: item.title,
              priceCents: item.priceCents,
            });
          }

          const orderStatuses = [
            'completed',
            'completed',
            'processing',
            'pending',
            'completed',
            'cancelled',
            'processing',
            'completed',
            'completed',
          ] as const;

          for (let i = 0; i < orderStatuses.length; i += 1) {
            const status = orderStatuses[i]!;
            const placedAt = new Date(now.getTime() - i * 1.5 * 24 * 60 * 60 * 1000);
            const lines = Array.from({ length: (i % 2) + 1 }, (_, j) => {
              const item = createdCatalog[(i + j) % createdCatalog.length]!;
              const quantity = ((i + j) % 3) + 1;
              return {
                ...item,
                quantity,
                totalCents: item.priceCents * quantity,
              };
            });
            const totalCents = lines.reduce((sum, line) => sum + line.totalCents, 0);
            const [order] = await db
              .insert(orders)
              .values({
                organizationId: m.id,
                storeId: activeStoreId,
                externalId: `${m.slug}-order-${i + 1}`,
                orderNumber: `#${1001 + i}`,
                status,
                financialStatus:
                  status === 'cancelled'
                    ? 'voided'
                    : status === 'pending'
                      ? 'pending'
                      : 'paid',
                totalCents,
                currency: m.store.currency,
                placedAt,
              })
              .returning();
            await db.insert(orderItems).values(
              lines.map((line) => ({
                organizationId: m.id,
                storeId: activeStoreId,
                orderId: order!.id,
                productId: line.productId,
                variantId: line.variantId,
                sku: line.sku,
                title: line.title,
                quantity: line.quantity,
                unitPriceCents: line.priceCents,
                totalCents: line.totalCents,
              })),
            );
          }

          await db.insert(alerts).values([
            {
              organizationId: m.id,
              storeId: activeStoreId,
              type: 'low_stock',
              severity: 'critical',
              status: 'open',
              title: 'Low stock: Trail Jacket',
              description:
                'Only 4 units are left. At the current sales speed, stock runs out in about 4 days.',
              evidenceJson: { sku: 'TJ-001', availableQty: 4 },
            },
            {
              organizationId: m.id,
              storeId: activeStoreId,
              type: 'low_stock',
              severity: 'warning',
              status: 'open',
              title: 'Low stock: Insulated Bottle',
              description: 'Only 3 units are left in the default location.',
              evidenceJson: { sku: 'IB-005', availableQty: 3 },
            },
            {
              organizationId: m.id,
              storeId: activeStoreId,
              type: 'slow_moving',
              severity: 'info',
              status: 'open',
              title: 'Slow-moving stock: Trail Backpack 30L',
              description:
                'No sales in the last 7 days. 12 units are still in stock.',
              evidenceJson: { sku: 'TB-030', availableQty: 12 },
            },
          ]);

          await db.insert(actionProposals).values({
            organizationId: m.id,
            storeId: activeStoreId,
            proposedByType: 'ai',
            actionType: 'inventory.restock',
            payloadJson: {
              sku: 'TJ-001',
              title: 'Trail Jacket',
              suggestedQuantity: 40,
              reason: 'Low stock with steady sales',
            },
            status: 'pending',
          });
        }
      }

      const [intReq] = await db
        .insert(integrationRequests)
        .values({
          organizationId: 'org_velvet_roast',
          platform: 'shopify',
          title: 'Shopify private app integration setup',
          description: 'Need help scoping read_orders and inventory webhooks for US store.',
          status: 'under_review',
          assignedAdminId: adminUserId,
        })
        .returning();

      if (intReq) {
        await db.insert(integrationRequestNotes).values({
          requestId: intReq.id,
          authorUserId: adminUserId,
          note: 'Reviewed store domain; waiting on merchant approval before issuing onboarding call.',
          isInternal: true,
        });
      }

      const [ticket] = await db
        .insert(supportTickets)
        .values({
          organizationId: 'org_urban_thread',
          subject: 'Laravel webhook returning 502 after deploy',
          description: 'Started seeing intermittent 502 responses from /api/ecomassist/webhook.',
          priority: 'high',
          status: 'open',
          assignedAdminId: adminUserId,
        })
        .returning();

      if (ticket) {
        await db.insert(supportTicketNotes).values({
          ticketId: ticket.id,
          authorUserId: adminUserId,
          note: 'Checked sync_runs error log; store SSL upstream timed out.',
          isInternal: true,
        });
      }

      await db.insert(announcements).values({
        title: 'Scheduled API gateway maintenance window',
        body: 'Platform webhook ingestion will undergo a 10-minute rolling upgrade this Sunday at 02:00 UTC.',
        category: 'maintenance',
        targetScope: 'all',
        targetOrganizationIds: [],
        publishedAt: new Date(),
        createdByUserId: adminUserId,
      });

      await db.insert(auditLogs).values({
        organizationId: null,
        actorType: 'system',
        actorRole: 'super_admin',
        actorUserId: adminUserId,
        action: 'platform.seed_initialized',
        resourceType: 'platform',
        resourceId: 'ecomassist',
        metadataJson: { note: 'Seeded default subscription plans, settings, and demo telemetry.' },
      });
    }

    console.log('Database seed completed successfully.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
