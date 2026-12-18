/** Local available-stock calculation (stock level minus this device's un-synced sales). */
import type { StockLevelRow } from '@/types/db';
import type { LocalSale } from '@/types/domain';

/**
 * Sum of quantities per product across this device's un-synced local sales.
 * (Includes failed items: the physical stock left the shelf either way.)
 */
export function pendingQtyByProduct(sales: readonly LocalSale[]): Record<string, number> {
  const pending: Record<string, number> = {};
  for (const sale of sales) {
    if (sale.synced) continue;
    for (const line of sale.lines) {
      if (!line.trackStock) continue;
      pending[line.productId] = (pending[line.productId] ?? 0) + line.quantity;
    }
  }
  return pending;
}

export function availableQty(stockQty: number, pendingQty: number): number {
  return stockQty - pendingQty;
}

/**
 * Available quantity per product id = stockLevels.quantity − un-synced sale qty.
 * Negative values are allowed (shown red as a warning; never blocks a sale).
 */
export function computeAvailableStock(
  stockLevels: readonly Pick<StockLevelRow, 'product_id' | 'quantity'>[],
  sales: readonly LocalSale[],
): Record<string, number> {
  const pending = pendingQtyByProduct(sales);
  const result: Record<string, number> = {};
  for (const level of stockLevels) {
    result[level.product_id] = availableQty(level.quantity, pending[level.product_id] ?? 0);
  }
  for (const [productId, qty] of Object.entries(pending)) {
    if (!(productId in result)) result[productId] = -qty;
  }
  return result;
}
