/**
 * Local IndexedDB database (Dexie). The UI ALWAYS reads from here via
 * `useLiveQuery` hooks; network code only moves data between Dexie and Supabase.
 */
import Dexie, { type Table } from 'dexie';
import type { CategoryRow, CustomerRow, ProductRow, SettingRow, StockLevelRow } from '@/types/db';
import type { LocalSale, MetaRow, OutboxItem } from '@/types/domain';

export const DB_NAME = 'front-page-club-pos';

export class ClubDb extends Dexie {
  products!: Table<ProductRow, string>;
  categories!: Table<CategoryRow, string>;
  stockLevels!: Table<StockLevelRow, string>;
  customers!: Table<CustomerRow, string>;
  settings!: Table<SettingRow, string>;
  outbox!: Table<OutboxItem, string>;
  localSales!: Table<LocalSale, string>;
  meta!: Table<MetaRow, string>;

  constructor(name: string = DB_NAME) {
    super(name);
    this.version(1).stores({
      products: 'id, category_id, name, sku, barcode, updated_at, is_active',
      categories: 'id, name, sort_order',
      stockLevels: 'product_id, updated_at',
      customers: 'id, name, phone, is_active',
      settings: 'key',
      outbox: 'id, status, type, createdAt, nextAttemptAt',
      localSales: 'id, localRef, createdAt, synced, deviceId, soldAt',
      meta: 'key',
    });
  }
}

export const db = new ClubDb();
