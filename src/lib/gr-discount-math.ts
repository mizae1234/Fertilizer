import { roundQty } from '@/lib/utils';

export type DiscountMode = 'AMOUNT' | 'PERCENT';

type NumericLike = number | string | { toString(): string } | null | undefined;

export interface GrDiscountLineInput {
    quantity: number | string;
    unitCost: NumericLike;
    itemDiscount?: NumericLike;
    itemDiscountPercent?: NumericLike;
}

export interface ComputedGrLineTotals {
    qty: number;
    grossUnitCost: number;
    lineGross: number;
    itemDiscount: number;
    itemDiscountPercent: number | null;
    lineAfterItemDiscount: number;
    unitCostAfterItemDiscount: number;
}

export interface ComputedGrBillTotals {
    grossSubtotal: number;
    itemDiscountTotal: number;
    /** Sum of line totals after item-level discounts (base for bill-level discount) */
    subtotal: number;
    /** Resolved bill-level discount in THB */
    discount: number;
    /** Resolved bill-level discount percent (null when entered as THB or 0) */
    discountPercent: number | null;
    /** Total combined discount (itemDiscountTotal + discount) */
    totalDiscount: number;
    /** Net goods value after all discounts, BEFORE VAT (used as product cost base) */
    netBeforeVat: number;
    /** VAT percentage rate (e.g. 0 or 7) */
    vatRate: number;
    /** Computed exclusive VAT amount in THB: roundMoney(netBeforeVat * vatRate / 100) */
    vatAmount: number;
    /** Final payable bill total including VAT (netBeforeVat + vatAmount) */
    netTotalAmount: number;
    /** Multiplier applied on post-item-discount line/unit cost: (subtotal - discount) / subtotal (pre-VAT) */
    discountRatio: number;
    lines: ComputedGrLineTotals[];
}

export const roundMoney = (val: number): number => Math.round(val * 100) / 100;

export function clampDiscountPercent(val: number): number {
    if (!Number.isFinite(val) || val <= 0) return 0;
    return Math.min(100, Math.max(0, roundMoney(val)));
}

/**
 * Convert UI input `(mode, rawText)` into normalized `{ amount, percent }` fields
 * suitable for `computeGrLineTotals` / `computeGrBillTotals` and server actions.
 */
export function resolveDiscountInputToFields(
    mode: DiscountMode,
    rawInput: string | number | null | undefined,
    maxBaseAmount?: number
): { amount: number; percent: number | null } {
    const parsed = typeof rawInput === 'number' ? rawInput : parseFloat(String(rawInput ?? '')) || 0;
    if (mode === 'PERCENT') {
        const pct = clampDiscountPercent(parsed);
        if (pct <= 0) {
            return { amount: 0, percent: null };
        }
        const computedAmt =
            maxBaseAmount !== undefined
                ? Math.min(Math.max(0, maxBaseAmount), roundMoney(Math.max(0, maxBaseAmount) * (pct / 100)))
                : 0;
        return { amount: computedAmt, percent: pct };
    }
    const clampedAmt =
        maxBaseAmount !== undefined
            ? Math.min(Math.max(0, maxBaseAmount), Math.max(0, roundMoney(parsed)))
            : Math.max(0, roundMoney(parsed));
    return { amount: clampedAmt, percent: null };
}

/**
 * Compute per-line gross total, resolved item discount (THB & optional %),
 * post-item-discount line total (`lineAfterItemDiscount`), and post-item-discount unit cost.
 */
export function computeGrLineTotals(item: GrDiscountLineInput): ComputedGrLineTotals {
    const qty = Math.max(0, roundQty(Number(item.quantity) || 0));
    const grossUnitCost = Math.max(0, Number(item.unitCost) || 0);
    const lineGross = roundMoney(qty * grossUnitCost);

    let itemDiscount = 0;
    let itemDiscountPercent: number | null = null;

    if (
        item.itemDiscountPercent !== null &&
        item.itemDiscountPercent !== undefined &&
        String(item.itemDiscountPercent).trim() !== ''
    ) {
        const rawPct = Number(item.itemDiscountPercent);
        if (Number.isFinite(rawPct) && rawPct > 0) {
            itemDiscountPercent = clampDiscountPercent(rawPct);
            itemDiscount = Math.min(lineGross, roundMoney(lineGross * (itemDiscountPercent / 100)));
        }
    } else if (item.itemDiscount !== null && item.itemDiscount !== undefined) {
        const parsedAmt = roundMoney(Number(item.itemDiscount) || 0);
        itemDiscount = Math.min(lineGross, Math.max(0, parsedAmt));
    }

    const lineAfterItemDiscount = Math.max(0, roundMoney(lineGross - itemDiscount));
    const unitCostAfterItemDiscount = qty > 0 ? lineAfterItemDiscount / qty : grossUnitCost;

    return {
        qty,
        grossUnitCost,
        lineGross,
        itemDiscount,
        itemDiscountPercent,
        lineAfterItemDiscount,
        unitCostAfterItemDiscount,
    };
}

/**
 * Compute Goods Receive totals across all items, supporting both item-level (`฿` or `%`)
 * and bill-level (`฿` or `%`) discounts.
 *
 * Accounting order:
 * 1. Each line deducts its own item discount -> `lineAfterItemDiscount` (stored in `GoodsReceiveItem.totalCost`).
 * 2. `subtotal` = sum of `lineAfterItemDiscount`.
 * 3. Bill-level `discount` (`฿` or `%` of `subtotal`) is deducted -> `netTotalAmount`.
 * 4. `discountRatio` = `(subtotal - discount) / subtotal` distributes bill-level discount proportionally.
 */
export function computeGrBillTotals(
    items: GrDiscountLineInput[],
    rawDiscount?: NumericLike,
    rawDiscountPercent?: NumericLike,
    rawVatRate?: NumericLike
): ComputedGrBillTotals {
    const lines = items.map(computeGrLineTotals);
    const grossSubtotal = roundMoney(lines.reduce((sum, l) => sum + l.lineGross, 0));
    const itemDiscountTotal = roundMoney(lines.reduce((sum, l) => sum + l.itemDiscount, 0));
    const subtotal = roundMoney(lines.reduce((sum, l) => sum + l.lineAfterItemDiscount, 0));

    let discount = 0;
    let discountPercent: number | null = null;

    if (
        rawDiscountPercent !== null &&
        rawDiscountPercent !== undefined &&
        String(rawDiscountPercent).trim() !== ''
    ) {
        const rawPct = Number(rawDiscountPercent);
        if (Number.isFinite(rawPct) && rawPct > 0) {
            discountPercent = clampDiscountPercent(rawPct);
            discount = Math.min(subtotal, roundMoney(subtotal * (discountPercent / 100)));
        }
    } else if (rawDiscount !== null && rawDiscount !== undefined) {
        const parsedDiscount = roundMoney(Number(rawDiscount) || 0);
        discount = Math.min(subtotal, Math.max(0, parsedDiscount));
    }

    const totalDiscount = roundMoney(itemDiscountTotal + discount);
    const netBeforeVat = Math.max(0, roundMoney(subtotal - discount));
    const parsedVatRate = Math.max(0, roundMoney(Number(rawVatRate) || 0));
    const vatRate = Number.isFinite(parsedVatRate) ? parsedVatRate : 0;
    const vatAmount = vatRate > 0 ? roundMoney(netBeforeVat * (vatRate / 100)) : 0;
    const netTotalAmount = roundMoney(netBeforeVat + vatAmount);
    const discountRatio = subtotal > 0 && discount > 0 ? (subtotal - discount) / subtotal : 1;

    return {
        grossSubtotal,
        itemDiscountTotal,
        subtotal,
        discount,
        discountPercent,
        totalDiscount,
        netBeforeVat,
        vatRate,
        vatAmount,
        netTotalAmount,
        discountRatio,
        lines,
    };
}

/**
 * Compute proportional effective unit cost after deducting bill-level GR discount
 * from a unit cost that has already accounted for any item-level discount.
 */
export function computeEffectiveGrUnitCost(
    rawUnitCost: NumericLike,
    discountRatio: number
): number {
    return (Number(rawUnitCost) || 0) * discountRatio;
}

/**
 * Compute effective net unit cost for a GoodsReceiveItem after deducting BOTH
 * its item-level discount (`฿` or `%`) and its proportional share of the bill-level discount.
 */
export function computeEffectiveGrItemUnitCost(
    item: GrDiscountLineInput,
    discountRatio: number
): number {
    const { unitCostAfterItemDiscount } = computeGrLineTotals(item);
    return unitCostAfterItemDiscount * discountRatio;
}
