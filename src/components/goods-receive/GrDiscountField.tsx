'use client';

import React from 'react';
import { formatCurrency } from '@/lib/utils';
import {
    resolveDiscountInputToFields,
    type DiscountMode,
} from '@/lib/gr-discount-math';

interface GrDiscountFieldProps {
    mode: DiscountMode;
    value: string;
    baseAmount: number;
    onModeChange: (nextMode: DiscountMode) => void;
    onValueChange: (nextValue: string) => void;
    variant?: 'item' | 'bill';
    disabled?: boolean;
    placeholder?: string;
}

/**
 * Reusable discount input with a `[฿ | %]` mode toggle and automatic resolved THB preview.
 * Used for both item-level line discounts and bill-level discounts in Goods Receive forms.
 */
export default function GrDiscountField({
    mode,
    value,
    baseAmount,
    onModeChange,
    onValueChange,
    variant = 'item',
    disabled = false,
    placeholder,
}: GrDiscountFieldProps) {
    const isBill = variant === 'bill';
    const safeBase = Math.max(0, baseAmount);
    const { amount: resolvedThb } = resolveDiscountInputToFields(mode, value, safeBase);

    const handleSwitchMode = (nextMode: DiscountMode) => {
        if (disabled || nextMode === mode) return;
        onModeChange(nextMode);
        // Clamp value to <= 100 if user switches from THB to % while holding > 100
        if (nextMode === 'PERCENT' && value.trim() !== '') {
            const num = parseFloat(value);
            if (Number.isFinite(num) && num > 100) {
                onValueChange('100');
            }
        }
    };

    const handleInputChange = (raw: string) => {
        if (raw === '') {
            onValueChange('');
            return;
        }
        const num = parseFloat(raw);
        if (!Number.isFinite(num) || num < 0) {
            onValueChange('0');
            return;
        }
        if (mode === 'PERCENT' && num > 100) {
            onValueChange('100');
            return;
        }
        onValueChange(raw);
    };

    return (
        <div className="space-y-1">
            <div
                className={`flex items-stretch rounded-lg border overflow-hidden transition-shadow ${
                    isBill
                        ? 'border-red-200 bg-red-50/30 focus-within:ring-2 focus-within:ring-red-400'
                        : 'border-gray-200 bg-white focus-within:ring-2 focus-within:ring-emerald-500'
                } ${disabled ? 'opacity-60 pointer-events-none' : ''}`}
            >
                {/* Mode Toggle: ฿ vs % */}
                <div
                    className={`flex shrink-0 border-r ${
                        isBill ? 'border-red-200 bg-red-50/70' : 'border-gray-200 bg-gray-50'
                    }`}
                >
                    <button
                        type="button"
                        onClick={() => handleSwitchMode('AMOUNT')}
                        disabled={disabled}
                        title="ลดเป็นจำนวนเงิน (บาท)"
                        className={`px-2 text-xs font-semibold transition-colors ${
                            mode === 'AMOUNT'
                                ? isBill
                                    ? 'bg-red-500 text-white'
                                    : 'bg-amber-500 text-white'
                                : 'text-gray-500 hover:text-gray-700'
                        }`}
                    >
                        ฿
                    </button>
                    <button
                        type="button"
                        onClick={() => handleSwitchMode('PERCENT')}
                        disabled={disabled}
                        title="ลดเป็นเปอร์เซ็นต์ (%)"
                        className={`px-2 text-xs font-semibold transition-colors ${
                            mode === 'PERCENT'
                                ? isBill
                                    ? 'bg-red-500 text-white'
                                    : 'bg-amber-500 text-white'
                                : 'text-gray-500 hover:text-gray-700'
                        }`}
                    >
                        %
                    </button>
                </div>

                {/* Numeric Value Input */}
                <input
                    type="number"
                    min={0}
                    max={mode === 'PERCENT' ? 100 : safeBase > 0 ? safeBase : undefined}
                    step="0.01"
                    value={value}
                    disabled={disabled}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => handleInputChange(e.target.value)}
                    placeholder={placeholder ?? (mode === 'PERCENT' ? '0%' : '0.00')}
                    className={`w-full min-w-0 px-2.5 ${
                        isBill ? 'py-1.5 text-red-600 font-medium' : 'py-2 text-gray-800'
                    } text-sm text-right tabular-nums bg-transparent outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`}
                />
            </div>

            {/* Live THB Deduction Preview when in % mode */}
            {mode === 'PERCENT' && resolvedThb > 0 && (
                <p
                    className={`text-[11px] tabular-nums text-right ${
                        isBill ? 'text-red-500 font-medium' : 'text-amber-600'
                    }`}
                >
                    คิดเป็น -{formatCurrency(resolvedThb)}
                </p>
            )}
        </div>
    );
}
