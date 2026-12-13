'use client';

import React, { useEffect, useState } from 'react';

interface VatRateInputProps {
    value: number;
    onChange: (nextRate: number) => void;
    autoFocus?: boolean;
    size?: 'sm' | 'md';
}

/**
 * Reusable numeric VAT percentage input (defaults to `0`, allows typing any custom rate `0..100`
 * including decimals like `1.5`, `3`, `5`, `7`). Keeps a local draft string while focused so
 * typing decimals or clearing the box never jumps awkwardly mid-keystroke.
 */
export default function VatRateInput({
    value,
    onChange,
    autoFocus = false,
    size = 'md',
}: VatRateInputProps) {
    const [focused, setFocused] = useState(false);
    const [draft, setDraft] = useState<string>(String(value || 0));

    useEffect(() => {
        if (!focused) {
            setDraft(String(value || 0));
        }
    }, [value, focused]);

    const handleChange = (raw: string) => {
        setDraft(raw);
        if (raw.trim() === '') {
            onChange(0);
            return;
        }
        const parsed = parseFloat(raw);
        if (!Number.isFinite(parsed) || parsed <= 0) {
            onChange(0);
            return;
        }
        const clamped = Math.min(100, Math.max(0, Math.round(parsed * 100) / 100));
        onChange(clamped);
    };

    const heightCls = size === 'sm' ? 'py-1 text-xs' : 'py-1.5 text-sm';

    return (
        <div className="inline-flex items-center gap-1.5">
            <div
                className={`inline-flex items-center rounded-lg border bg-white overflow-hidden transition-colors ${
                    value > 0
                        ? 'border-indigo-300 ring-1 ring-indigo-500/20'
                        : 'border-gray-200 focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/20'
                }`}
            >
                <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    autoFocus={autoFocus}
                    value={focused ? draft : String(value || 0)}
                    onFocus={(e) => {
                        setFocused(true);
                        setDraft(value > 0 ? String(value) : '0');
                        const target = e.target;
                        setTimeout(() => target.select(), 0);
                    }}
                    onBlur={() => {
                        setFocused(false);
                        setDraft(String(value || 0));
                    }}
                    onChange={(e) => handleChange(e.target.value)}
                    placeholder="0"
                    className={`w-20 px-2.5 ${heightCls} text-right font-semibold tabular-nums outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                        value > 0 ? 'text-indigo-700' : 'text-gray-700'
                    }`}
                />
                <span
                    className={`px-2 ${heightCls} bg-gray-50 border-l border-gray-200 font-semibold select-none ${
                        value > 0 ? 'text-indigo-600 bg-indigo-50/60' : 'text-gray-500'
                    }`}
                >
                    %
                </span>
            </div>
            {value > 0 && (
                <button
                    type="button"
                    onClick={() => {
                        setDraft('0');
                        onChange(0);
                    }}
                    title="รีเซ็ต VAT เป็น 0%"
                    className="px-2 py-1 rounded-md text-xs font-medium text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                >
                    ✕
                </button>
            )}
        </div>
    );
}
