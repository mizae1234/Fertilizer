'use client';

import React from 'react';
import { formatCurrency } from '@/lib/utils';
import type { ComputedGrBillTotals, DiscountMode } from '@/lib/gr-discount-math';
import GrDiscountField from './GrDiscountField';

interface GrBillSummaryCardProps {
    totals: ComputedGrBillTotals;
    editable?: boolean;
    isCancelled?: boolean;
    billDiscountMode?: DiscountMode;
    billDiscountValue?: string;
    onBillDiscountModeChange?: (nextMode: DiscountMode) => void;
    onBillDiscountValueChange?: (nextValue: string) => void;
}

/**
 * Modular Goods Receive summary card showing:
 * - Gross subtotal (before discounts)
 * - Item-level discount sum (when > 0)
 * - Post-item-discount subtotal (when item discounts exist)
 * - Bill-level discount (editable `[฿ | %]` field or read-only display with % badge)
 * - Final Net Total
 */
export default function GrBillSummaryCard({
    totals,
    editable = false,
    isCancelled = false,
    billDiscountMode = 'AMOUNT',
    billDiscountValue = '',
    onBillDiscountModeChange,
    onBillDiscountValueChange,
}: GrBillSummaryCardProps) {
    const {
        grossSubtotal,
        itemDiscountTotal,
        subtotal,
        discount,
        discountPercent,
        totalDiscount,
        netTotalAmount,
    } = totals;

    if (editable) {
        return (
            <div className="w-full sm:w-96 space-y-2">
                <div className="flex items-center justify-between text-sm text-gray-600">
                    <span>ยอดรวมก่อนส่วนลด</span>
                    <span className="font-medium tabular-nums">{formatCurrency(grossSubtotal)}</span>
                </div>

                {itemDiscountTotal > 0 && (
                    <>
                        <div className="flex items-center justify-between text-sm text-amber-600 font-medium">
                            <span>ส่วนลดรายสินค้ารวม</span>
                            <span className="tabular-nums">-{formatCurrency(itemDiscountTotal)}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-gray-500">
                            <span>ยอดหลังหักส่วนลดรายสินค้า</span>
                            <span className="font-medium tabular-nums">{formatCurrency(subtotal)}</span>
                        </div>
                    </>
                )}

                <div className="flex items-start justify-between gap-3 pt-0.5">
                    <label className="text-sm font-medium text-red-600 shrink-0 pt-1.5">
                        ส่วนลดท้ายบิล
                    </label>
                    <div className="w-44">
                        <GrDiscountField
                            variant="bill"
                            mode={billDiscountMode}
                            value={billDiscountValue}
                            baseAmount={subtotal}
                            onModeChange={(m) => onBillDiscountModeChange?.(m)}
                            onValueChange={(v) => onBillDiscountValueChange?.(v)}
                        />
                    </div>
                </div>

                {totalDiscount > 0 && (
                    <div className="space-y-0.5 text-right">
                        {itemDiscountTotal > 0 && discount > 0 && (
                            <p className="text-xs font-medium text-rose-600 tabular-nums">
                                รวมส่วนลดทั้งหมด: -{formatCurrency(totalDiscount)}
                            </p>
                        )}
                        <p className="text-[11px] text-gray-400">
                            * ระบบจะหักส่วนลดเข้าต้นทุนสุทธิของสินค้าให้อัตโนมัติเมื่ออนุมัติ
                        </p>
                    </div>
                )}

                <div className="pt-2 border-t border-gray-200 flex items-center justify-between">
                    <span className="text-sm font-semibold text-gray-700">มูลค่าสุทธิ</span>
                    <span className="text-xl font-bold text-emerald-600 tabular-nums">
                        {formatCurrency(netTotalAmount)}
                    </span>
                </div>
            </div>
        );
    }

    // Read-only mode (APPROVED / CANCELLED / REJECTED)
    return (
        <div className="w-full sm:w-80 space-y-1.5">
            {totalDiscount > 0 && (
                <>
                    <div className="flex justify-between items-center text-sm text-gray-600">
                        <span>ยอดรวมก่อนส่วนลด</span>
                        <span className="tabular-nums">{formatCurrency(grossSubtotal)}</span>
                    </div>
                    {itemDiscountTotal > 0 && (
                        <div className="flex justify-between items-center text-sm font-medium text-amber-600">
                            <span>ส่วนลดรายสินค้ารวม</span>
                            <span className="tabular-nums">-{formatCurrency(itemDiscountTotal)}</span>
                        </div>
                    )}
                    {discount > 0 && (
                        <div className="flex justify-between items-center text-sm font-medium text-red-600">
                            <span>
                                ส่วนลดท้ายบิล
                                {discountPercent ? ` (${discountPercent}%)` : ''}
                            </span>
                            <span className="tabular-nums">-{formatCurrency(discount)}</span>
                        </div>
                    )}
                    {itemDiscountTotal > 0 && discount > 0 && (
                        <div className="flex justify-between items-center text-xs text-gray-500">
                            <span>รวมส่วนลดทั้งหมด</span>
                            <span className="tabular-nums font-medium">
                                -{formatCurrency(totalDiscount)}
                            </span>
                        </div>
                    )}
                </>
            )}

            <div
                className={`flex justify-between items-center ${
                    totalDiscount > 0 ? 'pt-1.5 border-t border-gray-200' : ''
                }`}
            >
                <span className="text-sm font-semibold text-gray-600">
                    {totalDiscount > 0 ? 'มูลค่าสุทธิ' : 'มูลค่ารวม'}
                </span>
                <span
                    className={`text-lg font-bold tabular-nums ${
                        isCancelled ? 'text-gray-400 line-through' : 'text-emerald-600'
                    }`}
                >
                    {formatCurrency(netTotalAmount)}
                </span>
            </div>
        </div>
    );
}
