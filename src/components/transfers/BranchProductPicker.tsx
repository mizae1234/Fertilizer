'use client';

import React, { useState, useEffect, useRef } from 'react';

export interface BranchPickerProduct {
    id: string;
    code: string;
    name: string;
    unit: string;
    cost?: number | string;
    costMethod?: string | null;
    barcode?: string | null;
    brand?: string | null;
    productStocks?: { warehouseId: string; quantity: number }[];
}

interface BranchProductPickerProps {
    products: BranchPickerProduct[];
    value: string;
    onChange: (productId: string, product: BranchPickerProduct) => void;
    stockWarehouseId?: string;
}

/**
 * Searchable product dropdown for Branch Transfer forms.
 * Matches across product name, code (including 5-digit padded numeric search), barcode, and brand.
 */
export default function BranchProductPicker({
    products,
    value,
    onChange,
    stockWarehouseId,
}: BranchProductPickerProps) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const searchTokens = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const filtered = products.filter((p) => {
        if (searchTokens.length === 0) return true;
        const name = (p.name || '').toLowerCase();
        const code = (p.code || '').toLowerCase();
        const barcode = (p.barcode || '').toLowerCase();
        const brand = (p.brand || '').toLowerCase();
        return searchTokens.every((t) => {
            const padded = /^\d+$/.test(t) ? t.padStart(5, '0') : t;
            return (
                name.includes(t) ||
                code.includes(t) ||
                code.includes(padded) ||
                barcode.includes(t) ||
                brand.includes(t)
            );
        });
    });

    const selected = products.find((p) => p.id === value);

    return (
        <div ref={ref} className={`relative ${open ? 'z-50' : ''}`}>
            <button
                type="button"
                onClick={() => {
                    setOpen(!open);
                    setSearch('');
                }}
                className="w-full px-3 py-2 sm:py-2.5 rounded-lg border border-gray-200 text-sm bg-white text-left flex items-center justify-between gap-2 hover:border-gray-300 transition-colors"
            >
                <span className={selected ? 'text-gray-800 truncate' : 'text-gray-400 truncate'}>
                    {selected ? `${selected.code} - ${selected.name} (${selected.unit})` : 'เลือกสินค้าในสาขานี้...'}
                </span>
                <svg
                    className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
            </button>

            {open && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl z-50 overflow-hidden">
                    <div className="p-2 border-b border-gray-100">
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="🔍 พิมพ์ชื่อ, รหัสสินค้า, ยี่ห้อ หรือบาร์โค้ด..."
                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent"
                            autoFocus
                        />
                    </div>
                    <div className="max-h-56 overflow-y-auto">
                        {filtered.length === 0 ? (
                            <div className="px-4 py-6 text-center text-sm text-gray-400">
                                ไม่พบสินค้าในสาขานี้
                            </div>
                        ) : (
                            filtered.slice(0, 100).map((p) => {
                                const whStock = stockWarehouseId
                                    ? Math.round(
                                          (p.productStocks?.find(
                                              (s) => s.warehouseId === stockWarehouseId
                                          )?.quantity ?? 0) * 10000
                                      ) / 10000
                                    : null;
                                return (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => {
                                            onChange(p.id, p);
                                            setOpen(false);
                                        }}
                                        className={`w-full text-left px-3 py-2.5 text-sm hover:bg-teal-50 transition-colors flex items-center gap-2 border-b border-gray-50 last:border-0 ${
                                            value === p.id
                                                ? 'bg-teal-50 text-teal-700 font-medium'
                                                : 'text-gray-700'
                                        }`}
                                    >
                                        <span className="font-mono text-xs text-gray-400 shrink-0 w-14">
                                            {p.code}
                                        </span>
                                        <span className="truncate flex-1">{p.name}</span>
                                        <span className="text-xs text-gray-400 shrink-0">
                                            ({p.unit})
                                        </span>
                                        {whStock !== null && (
                                            <span
                                                className={`text-xs font-medium shrink-0 ml-1 ${
                                                    whStock > 0 ? 'text-emerald-600' : 'text-rose-500'
                                                }`}
                                            >
                                                คงเหลือ {whStock.toLocaleString()}
                                            </span>
                                        )}
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
