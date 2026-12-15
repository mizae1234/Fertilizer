import type { Prisma } from '@/generated/prisma/client';
import {
    computeGrLineTotals,
    computeGrBillTotals,
    computeEffectiveGrUnitCost,
    computeEffectiveGrItemUnitCost,
    type DiscountMode,
    type GrDiscountLineInput,
    type ComputedGrLineTotals,
    type ComputedGrBillTotals,
} from '@/lib/gr-discount-math';

export {
    computeGrLineTotals,
    computeGrBillTotals,
    computeEffectiveGrUnitCost,
    computeEffectiveGrItemUnitCost,
    type DiscountMode,
    type GrDiscountLineInput,
    type ComputedGrLineTotals,
    type ComputedGrBillTotals,
};

type DbWithGoodsReceive = {
    goodsReceive: {
        findMany: (args: {
            where: Prisma.GoodsReceiveWhereInput;
            select: { grNumber: true };
        }) => Promise<{ grNumber: string }[]>;
    };
    branchTransfer?: {
        findMany: (args: {
            where: Prisma.BranchTransferWhereInput;
            select: { transferNumber: true };
        }) => Promise<{ transferNumber: string }[]>;
    };
};

/**
 * Fetch unique `grNumber` / `transferNumber` references of all CANCELLED Goods Receives
 * and CANCELLED incoming Branch Transfers involving any of the given `productIds`.
 */
export async function getCancelledGrNumbers(
    db: DbWithGoodsReceive,
    productIds: string[]
): Promise<string[]> {
    if (productIds.length === 0) return [];
    const [cancelledGrs, cancelledBts] = await Promise.all([
        db.goodsReceive.findMany({
            where: {
                status: 'CANCELLED',
                items: { some: { productId: { in: productIds } } },
            },
            select: { grNumber: true },
        }),
        db.branchTransfer
            ? db.branchTransfer.findMany({
                  where: {
                      status: 'CANCELLED',
                      items: { some: { productId: { in: productIds } } },
                  },
                  select: { transferNumber: true },
              })
            : Promise.resolve([]),
    ]);
    return [...cancelledGrs.map(g => g.grNumber), ...cancelledBts.map(b => b.transferNumber)];
}

/**
 * Build a Prisma `StockTransactionWhereInput` for active (non-cancelled)
 * positive `GOODS_RECEIVE` / `BRANCH_TRANSFER_IN` rows. Preserves initial stock imports where
 * `reference` is `null` while excluding cancelled references.
 */
export function buildActiveReceiveTxWhere(params: {
    productId: string;
    warehouseId?: string;
    cancelledRefs: string[];
}): Prisma.StockTransactionWhereInput {
    const { productId, warehouseId, cancelledRefs } = params;
    return {
        productId,
        ...(warehouseId ? { warehouseId } : {}),
        type: { in: ['GOODS_RECEIVE', 'BRANCH_TRANSFER_IN'] },
        quantity: { gt: 0 },
        ...(cancelledRefs.length > 0
            ? {
                  OR: [
                      { reference: null },
                      { reference: { notIn: cancelledRefs } },
                  ],
              }
            : {}),
    };
}

export interface CostSample {
    quantity: number;
    unitCost: number | Prisma.Decimal | string;
    itemDiscount?: number | Prisma.Decimal | string | null;
    itemDiscountPercent?: number | Prisma.Decimal | string | null;
}

/**
 * Compute weighted average unit cost rounded to 2 decimal places.
 */
export function computeWeightedAvgCost(samples: CostSample[]): number {
    if (samples.length === 0) return 0;
    const totalQty = samples.reduce((sum, s) => sum + Number(s.quantity), 0);
    if (totalQty <= 0) return 0;
    const totalValue = samples.reduce((sum, s) => sum + Number(s.quantity) * Number(s.unitCost), 0);
    return Math.round((totalValue / totalQty) * 100) / 100;
}

/**
 * Pick the most recent unit cost from `samples` (ordered newest-first).
 * When the latest receive belongs to a multi-line GR / Branch Transfer (`reference`),
 * blends all lines of that same document by quantity (e.g. 10 paid @ 50 + 3 freebies @ 0 => 500 / 13 = 38.46).
 */
export function pickLatestReceiveCost(
    samples: Array<{
        quantity?: number;
        unitCost: number | Prisma.Decimal | string;
        reference?: string | null;
    }>
): number {
    if (samples.length === 0) return 0;
    const latest = samples[0];
    if (latest.reference) {
        const sameRefSamples = samples.filter(s => s.reference === latest.reference);
        const totalQty = sameRefSamples.reduce((sum, s) => sum + Number(s.quantity ?? 1), 0);
        if (totalQty > 0) {
            const totalVal = sameRefSamples.reduce(
                (sum, s) => sum + Number(s.quantity ?? 1) * Number(s.unitCost),
                0
            );
            return Math.round((totalVal / totalQty) * 100) / 100;
        }
    }
    return Math.round(Number(latest.unitCost) * 100) / 100;
}

