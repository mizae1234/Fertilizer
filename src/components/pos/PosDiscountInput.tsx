'use client';

import React from 'react';
import { formatCurrency } from '@/lib/utils';
import {
    resolveDiscountInputToFields,
    type DiscountMode,
} from '@/lib/gr-discount-math';

interface PosDiscountInputProps {
    mode: DiscountMode;
    value: string;
    baseAmount: number;
    onModeChange: (nextMode: DiscountMode) => void;
    onValueChange: (nextValue: string) => void;
    size?: 'xs' | 'sm' | 'md';
    autoFocus?: boolean;
    placeholder?: string;
}

/**
 * Compact `[฿ | %]` discount input tailored for POS cart lines, POS bill-level discount bar,
 * and Sale detail edit forms. Dynamically previews the resolved THB deduction in `%` mode.
 */
export default function PosDiscountInput({
    mode,
    value,
    baseAmount,
    onModeChange,
    onValueChange,
    size = 'sm',
    autoFocus = false,
    placeholder,
}: PosDiscountInputProps) {
    const safeBase = Math.max(0, baseAmount);
    const { amount: resolvedThb } = resolveDiscountInputToFields(mode, value, safeBase);

    const handleSwitchMode = (nextMode: DiscountMode) => {
        if (nextMode === mode) return;
        onModeChange(nextMode);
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

    const wrapperClasses =
        size === 'xs'
            ? 'inline-flex items-stretch rounded border border-gray-200 bg-white overflow-hidden focus-within:ring-1 focus-within:ring-red-400'
            : size === 'sm'
              ? 'inline-flex items-stretch rounded-md border border-gray-200 bg-white overflow-hidden focus-within:ring-1 focus-within:ring-red-400'
              : 'inline-flex items-stretch rounded-lg border border-red-200 bg-white overflow-hidden focus-within:ring-2 focus-within:ring-red-300';

    const toggleBtnClasses = (active: boolean) => {
        const pad =
            size === 'xs'
                ? 'px-1.5 py-0.5 text-[10px]'
                : size === 'sm'
                  ? 'px-1.5 py-0.5 text-[11px]'
                  : 'px-2.5 py-1.5 text-xs';
        return `${pad} font-semibold transition-colors ${
            active ? 'bg-red-500 text-white' : 'bg-gray-50 text-gray-500 hover:text-gray-700'
        }`;
    };

    const inputClasses =
        size === 'xs'
            ? 'w-14 px-1 py-0.5 text-[10px] text-right font-medium text-red-600 tabular-nums outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none'
            : size === 'sm'
              ? 'w-20 px-1.5 py-0.5 text-xs text-right font-medium text-red-600 tabular-nums outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none'
              : 'w-28 sm:w-32 px-2.5 py-1.5 text-sm text-right font-semibold text-red-600 tabular-nums outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';

    return (
        <div className="inline-flex items-center gap-1.5 flex-wrap">
            <div className={wrapperClasses}>
                <div className="flex shrink-0 border-r border-gray-200">
                    <button
                        type="button"
                        onClick={() => handleSwitchMode('AMOUNT')}
                        title="ลดเป็นบาท (฿)"
                        className={toggleBtnClasses(mode === 'AMOUNT')}
                    >
                        ฿
                    </button>
                    <button
                        type="button"
                        onClick={() => handleSwitchMode('PERCENT')}
                        title="ลดเป็นเปอร์เซ็นต์ (%)"
                        className={toggleBtnClasses(mode === 'PERCENT')}
                    >
                        %
                    </button>
                </div>
                <input
                    type="number"
                    min={0}
                    max={mode === 'PERCENT' ? 100 : safeBase > 0 ? safeBase : undefined}
                    step="0.01"
                    value={value}
                    autoFocus={autoFocus}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => handleInputChange(e.target.value)}
                    placeholder={placeholder ?? (mode === 'PERCENT' ? '0%' : '0')}
                    className={inputClasses}
                />
            </div>

            {mode === 'PERCENT' && resolvedThb > 0 && (
                <span
                    className={`text-red-500 font-medium tabular-nums whitespace-nowrap ${
                        size === 'md' ? 'text-xs' : 'text-[10px]'
                    }`}
                >
                    (-{formatCurrency(resolvedThb)})
                </span>
            )}
        </div>
    );
}
