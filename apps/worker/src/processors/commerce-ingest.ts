import {
  and,
  customers,
  eq,
  inArray,
  inventoryLevels,
  notInArray,
  orderItems,
  orders,
  productVariants,
  products,
  type Database,
} from '@aiem/database';
import {
  WooCommerceError,
  mapWooCustomer,
  mapWooOrder,
  mapWooProduct,
  mapWooVariation,
  type MappedCustomer,
  type MappedOrder,
  type MappedProduct,
  type MappedVariant,
  type WooCustomer,
  type WooOrder,
  type WooPage,
  type WooProduct,
  type WooVariation,
} from '@aiem/integration-sdk';

export interface StoreScope {
  organizationId: string;
  storeId: string;
}

export interface WooProductFetchClient {
  listProductVariations(
    productId: number,
    params?: { page?: number; perPage?: number },
  ): Promise<WooPage<WooVariation>>;
}

const MAX_VARIATION_PAGES = 1000;

export async function upsertProductWithVariants(
  db: Database,
  scope: StoreScope,
  product: MappedProduct,
  variants: MappedVariant[],
): Promise<{ productId: string; variantCount: number }> {
  const now = new Date();
  return db.transaction(async (tx) => {
    const productRows = await tx
      .insert(products)
      .values({
        organizationId: scope.organizationId,
        storeId: scope.storeId,
        externalId: product.externalId,
        sku: product.sku,
        title: product.title,
        status: product.status,
        priceCents: product.priceCents,
        currency: product.currency,
        rawPayload: null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [products.storeId, products.externalId],
        set: {
          organizationId: scope.organizationId,
          sku: product.sku,
          title: product.title,
          status: product.status,
          priceCents: product.priceCents,
          currency: product.currency,
          rawPayload: null,
          updatedAt: now,
        },
      })
      .returning({ id: products.id });
    const productId = productRows[0]!.id;

    const variantIds: string[] = [];
    for (const variant of variants) {
      const variantRows = await tx
        .insert(productVariants)
        .values({
          organizationId: scope.organizationId,
          storeId: scope.storeId,
          productId,
          externalId: variant.externalId,
          sku: variant.sku,
          title: variant.title,
          priceCents: variant.priceCents,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [productVariants.storeId, productVariants.externalId],
          set: {
            organizationId: scope.organizationId,
            productId,
            sku: variant.sku,
            title: variant.title,
            priceCents: variant.priceCents,
            updatedAt: now,
          },
        })
        .returning({ id: productVariants.id });
      const variantId = variantRows[0]!.id;
      variantIds.push(variantId);

      await tx
        .insert(inventoryLevels)
        .values({
          organizationId: scope.organizationId,
          storeId: scope.storeId,
          variantId,
          locationName: 'default',
          availableQty: variant.stockQuantity,
          reservedQty: 0,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [inventoryLevels.variantId, inventoryLevels.locationName],
          set: {
            organizationId: scope.organizationId,
            storeId: scope.storeId,
            availableQty: variant.stockQuantity,
            updatedAt: now,
          },
        });
    }

    if (variantIds.length > 0) {
      await tx
        .delete(productVariants)
        .where(
          and(
            eq(productVariants.storeId, scope.storeId),
            eq(productVariants.productId, productId),
            notInArray(productVariants.id, variantIds),
          ),
        );
    } else {
      await tx
        .delete(productVariants)
        .where(
          and(
            eq(productVariants.storeId, scope.storeId),
            eq(productVariants.productId, productId),
          ),
        );
    }

    return { productId, variantCount: variants.length };
  });
}

export async function upsertFetchedWooProduct(
  db: Database,
  scope: StoreScope,
  client: WooProductFetchClient,
  storeCurrency: string,
  rawProduct: WooProduct,
): Promise<{ productId: string; variantCount: number }> {
  const product = mapWooProduct(rawProduct, storeCurrency);
  let variants: MappedVariant[];
  if (product.type === 'variable') {
    variants = [];
    for (let page = 1; page <= MAX_VARIATION_PAGES; page += 1) {
      const result = await client.listProductVariations(rawProduct.id, {
        page,
        perPage: 100,
      });
      for (const variation of result.items) {
        variants.push(mapWooVariation(product, variation));
      }
      if (result.items.length === 0 || page >= result.totalPages) break;
      if (page === MAX_VARIATION_PAGES) {
        throw new WooCommerceError(
          'provider_unavailable',
          'WooCommerce pagination limit was reached.',
        );
      }
    }
  } else {
    variants = [
      {
        externalId: product.externalId,
        sku: product.sku,
        title: product.title,
        priceCents: product.priceCents,
        stockQuantity: product.stockQuantity,
      },
    ];
  }
  return upsertProductWithVariants(db, scope, product, variants);
}

export async function deleteProductByExternalId(
  db: Database,
  scope: StoreScope,
  externalId: string,
): Promise<boolean> {
  const rows = await db
    .delete(products)
    .where(
      and(
        eq(products.organizationId, scope.organizationId),
        eq(products.storeId, scope.storeId),
        eq(products.externalId, externalId),
      ),
    )
    .returning({ id: products.id });
  return rows.length > 0;
}

export async function upsertCustomer(
  db: Database,
  scope: StoreScope,
  customer: MappedCustomer,
): Promise<{ customerId: string }> {
  const now = new Date();
  const rows = await db
    .insert(customers)
    .values({
      organizationId: scope.organizationId,
      storeId: scope.storeId,
      externalId: customer.externalId,
      email: customer.email,
      firstName: customer.firstName,
      lastName: customer.lastName,
      currency: customer.currency,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [customers.storeId, customers.externalId],
      set: {
        organizationId: scope.organizationId,
        email: customer.email,
        firstName: customer.firstName,
        lastName: customer.lastName,
        currency: customer.currency,
        updatedAt: now,
      },
    })
    .returning({ id: customers.id });
  return { customerId: rows[0]!.id };
}

export async function upsertWooCustomer(
  db: Database,
  scope: StoreScope,
  storeCurrency: string,
  rawCustomer: WooCustomer,
): Promise<{ customerId: string }> {
  return upsertCustomer(
    db,
    scope,
    mapWooCustomer(rawCustomer, storeCurrency),
  );
}

export async function deleteCustomerByExternalId(
  db: Database,
  scope: StoreScope,
  externalId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const customerRows = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.organizationId, scope.organizationId),
          eq(customers.storeId, scope.storeId),
          eq(customers.externalId, externalId),
        ),
      )
      .limit(1);
    const customer = customerRows[0];
    if (!customer) return false;

    await tx
      .update(orders)
      .set({ customerId: null, updatedAt: new Date() })
      .where(
        and(
          eq(orders.organizationId, scope.organizationId),
          eq(orders.storeId, scope.storeId),
          eq(orders.customerId, customer.id),
        ),
      );
    await tx
      .delete(customers)
      .where(
        and(
          eq(customers.organizationId, scope.organizationId),
          eq(customers.storeId, scope.storeId),
          eq(customers.id, customer.id),
        ),
      );
    return true;
  });
}

export async function upsertOrderWithItems(
  db: Database,
  scope: StoreScope,
  order: MappedOrder,
): Promise<{ orderId: string; itemCount: number }> {
  const now = new Date();
  return db.transaction(async (tx) => {
    let customerId: string | null = null;
    if (order.customerExternalId) {
      const customerRows = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(
          and(
            eq(customers.organizationId, scope.organizationId),
            eq(customers.storeId, scope.storeId),
            eq(customers.externalId, order.customerExternalId),
          ),
        )
        .limit(1);
      customerId = customerRows[0]?.id ?? null;
    }

    const productExternalIds = [
      ...new Set(order.items.map((item) => item.externalProductId)),
    ];
    const variantExternalIds = [
      ...new Set(order.items.map((item) => item.externalVariantId)),
    ];
    const productRows =
      productExternalIds.length > 0
        ? await tx
            .select({ id: products.id, externalId: products.externalId })
            .from(products)
            .where(
              and(
                eq(products.organizationId, scope.organizationId),
                eq(products.storeId, scope.storeId),
                inArray(products.externalId, productExternalIds),
              ),
            )
        : [];
    const variantRows =
      variantExternalIds.length > 0
        ? await tx
            .select({
              id: productVariants.id,
              externalId: productVariants.externalId,
            })
            .from(productVariants)
            .where(
              and(
                eq(productVariants.organizationId, scope.organizationId),
                eq(productVariants.storeId, scope.storeId),
                inArray(productVariants.externalId, variantExternalIds),
              ),
            )
        : [];
    const productMap = new Map(
      productRows.map((row) => [row.externalId, row.id]),
    );
    const variantMap = new Map(
      variantRows.map((row) => [row.externalId, row.id]),
    );

    const orderRows = await tx
      .insert(orders)
      .values({
        organizationId: scope.organizationId,
        storeId: scope.storeId,
        externalId: order.externalId,
        customerId,
        orderNumber: order.orderNumber,
        status: order.status,
        financialStatus: order.financialStatus,
        totalCents: order.totalCents,
        currency: order.currency,
        placedAt: order.placedAt,
        rawPayload: null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [orders.storeId, orders.externalId],
        set: {
          organizationId: scope.organizationId,
          customerId,
          orderNumber: order.orderNumber,
          status: order.status,
          financialStatus: order.financialStatus,
          totalCents: order.totalCents,
          currency: order.currency,
          placedAt: order.placedAt,
          rawPayload: null,
          updatedAt: now,
        },
      })
      .returning({ id: orders.id });
    const orderId = orderRows[0]!.id;

    await tx
      .delete(orderItems)
      .where(
        and(
          eq(orderItems.orderId, orderId),
          eq(orderItems.storeId, scope.storeId),
        ),
      );
    if (order.items.length > 0) {
      await tx.insert(orderItems).values(
        order.items.map((item) => ({
          organizationId: scope.organizationId,
          storeId: scope.storeId,
          orderId,
          productId: productMap.get(item.externalProductId) ?? null,
          variantId: variantMap.get(item.externalVariantId) ?? null,
          sku: item.sku,
          title: item.title,
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
          totalCents: item.totalCents,
        })),
      );
    }
    return { orderId, itemCount: order.items.length };
  });
}

export async function upsertWooOrder(
  db: Database,
  scope: StoreScope,
  storeCurrency: string,
  rawOrder: WooOrder,
): Promise<{ orderId: string; itemCount: number }> {
  return upsertOrderWithItems(
    db,
    scope,
    mapWooOrder(rawOrder, storeCurrency),
  );
}

export async function deleteOrderByExternalId(
  db: Database,
  scope: StoreScope,
  externalId: string,
): Promise<boolean> {
  const rows = await db
    .delete(orders)
    .where(
      and(
        eq(orders.organizationId, scope.organizationId),
        eq(orders.storeId, scope.storeId),
        eq(orders.externalId, externalId),
      ),
    )
    .returning({ id: orders.id });
  return rows.length > 0;
}
