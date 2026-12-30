import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
export const state = sqliteTable('monitor_state', {
  key: text('key').primaryKey(), value: text('value').notNull(), updatedAt: text('updated_at').notNull(),
});

export const priceClockTicket=sqliteTable('price_clock_ticket',{scope:text('scope').primaryKey(),ticket:text('ticket').notNull(),expires:text('expires').notNull()});
export const priceClockQueue=sqliteTable('price_clock_queue',{
  id:text('id').primaryKey(),owner:text('owner').notNull(),due:integer('due').notNull()
},t=>[index('price_clock_due').on(t.due),index('price_clock_owner').on(t.owner,t.due)]);

export const adClockTicket=sqliteTable('ad_clock_ticket',{scope:text('scope').primaryKey(),ticket:text('ticket').notNull(),expires:text('expires').notNull()});
export const syncTickets=sqliteTable('workbench_sync_ticket',{scope:text('scope').primaryKey(),ticket:text('ticket').notNull(),expires:text('expires').notNull()});

export const skuCategories = sqliteTable('sku_category', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull().unique(),
});

export const skuCategoryProducts = sqliteTable('sku_category_product', {
  storeId: text('store_id').notNull(),
  clientId: text('client_id').notNull(),
  sku: text('sku').notNull(),
  offer: text('offer').notNull(),
  name: text('name').notNull(),
  categoryId: text('category_id').references(() => skuCategories.id, { onDelete: 'set null' }),
}, t => [primaryKey({columns: [t.storeId, t.clientId, t.sku]}), index('sku_category_product_category').on(t.categoryId)]);

export const pageVisits = sqliteTable('page_visit', {
  id: integer('id').primaryKey({autoIncrement:true}),
  eventId: text('event_id').notNull().unique(),
  visitedAt: integer('visited_at').notNull(),
  userId: text('user_id'),
  account: text('account'),
  module: text('module').notNull(),
}, t => [
  index('page_visit_time').on(t.visitedAt,t.id),
  index('page_visit_account_time').on(t.account,t.visitedAt,t.id),
  index('page_visit_module_time').on(t.module,t.visitedAt,t.id),
]);

export const planStatusControl = sqliteTable('plan_status_control', {
  storeId:text('store_id').notNull(), clientId:text('client_id').notNull(), planKey:text('plan_key').notNull(),
  revision:integer('revision').notNull(), manual:text('manual'), fallback:text('fallback').notNull(),
  synced:text('synced'), snapshot:text('snapshot').notNull(),
},t=>[primaryKey({columns:[t.storeId,t.clientId,t.planKey]})]);

export const planStatusAudit = sqliteTable('plan_status_audit', {
  id:integer('id').primaryKey({autoIncrement:true}),storeId:text('store_id').notNull(),clientId:text('client_id').notNull(),
  planKey:text('plan_key').notNull(),action:text('action').notNull(),before:text('before_status').notNull(),after:text('after_status').notNull(),
  subject:text('subject').notNull(),actor:text('actor').notNull(),at:text('at').notNull(),
},t=>[index('plan_status_audit_lookup').on(t.storeId,t.clientId,t.planKey,t.id)]);
