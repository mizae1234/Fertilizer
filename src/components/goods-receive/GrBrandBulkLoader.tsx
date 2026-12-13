'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface BrandLoadableProduct {
    id: string;
    code: string;
    name: string;
    unit: string;
    brand?: string | null;
}

interface GrBrandBulkLoaderProps<T extends BrandLoadableProduct> {
    products: T[];
    existingProductIds: Set<string>;
    zeroQuantityCount: number;
    onLoadBrandProducts: (brandProducts: T[], brandName: string) => void;
    onClearZeroQuantityRows?: () => void;
}

/**
 * Modular Goods Receive toolbar with a searchable Brand combobox (`Product.brand`)
 * that pre-populates all products of the chosen brand into the GR item list with
 * `quantity = 0` and `unitCost = 0`, skipping any products already in the bill.
 */
export default function GrBrandBulkLoader<T extends BrandLoadableProduct>({
    products,
    existingProductIds,
    zeroQuantityCount,
    onLoadBrandProducts,
    onClearZeroQuantityRows,
}: GrBrandBulkLoaderProps<T>) {
    const [selectedBrand, setSelectedBrand] = useState('');
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, []);

    const brandOptions = useMemo(() => {
        const map = new Map<string, { totalCount: number; remainingCount: number }>();
        for (const p of products) {
            const b = (p.brand || '').trim();
            if (!b) continue;
            const entry = map.get(b) || { totalCount: 0, remainingCount: 0 };
            entry.totalCount += 1;
            if (!existingProductIds.has(p.id)) {
                entry.remainingCount += 1;
            }
            map.set(b, entry);
        }
        return Array.from(map.entries())
            .sort((a, b) => a[0].localeCompare(b[0], 'th'))
            .map(([brand, stats]) => ({
                brand,
                totalCount: stats.totalCount,
                remainingCount: stats.remainingCount,
            }));
    }, [products, existingProductIds]);

    const filteredBrands = useMemo(() => {
        const tokens = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
        if (tokens.length === 0) return brandOptions;
        return brandOptions.filter((opt) => {
            const hay = opt.brand.toLowerCase();
            return tokens.every((t) => hay.includes(t));
        });
    }, [brandOptions, search]);

    if (brandOptions.length === 0) return null;

    const handleLoad = (brandToLoad: string) => {
        const cleanBrand = brandToLoad.trim();
        if (!cleanBrand) return;
        const matching = products
            .filter(
                (p) =>
                    (p.brand || '').trim().toLowerCase() === cleanBrand.toLowerCase() &&
                    !existingProductIds.has(p.id)
            )
            .sort((a, b) => a.code.localeCompare(b.code, 'th'));
        setSelectedBrand(cleanBrand);
        setOpen(false);
        setSearch('');
        onLoadBrandProducts(matching, cleanBrand);
    };

    const selectedStats = brandOptions.find((o) => o.brand === selectedBrand);

    return (
        <div
            className={`mb-4 p-3 sm:p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-100 space-y-2 relative ${
                open ? 'z-40' : 'z-20'
            }`}
        >
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-emerald-800 shrink-0">
                    🏷️ นำเข้าตามยี่ห้อ:
                </span>

                {/* Searchable Brand Picker */}
                <div ref={containerRef} className="relative flex-1 min-w-[220px] sm:max-w-sm">
                    <div className="relative">
                        <input
                            type="text"
                            value={
                                open
                                    ? search
                                    : selectedBrand
                                      ? `${selectedBrand}${selectedStats ? ` (${selectedStats.totalCount} รายการ)` : ''}`
                                      : ''
                            }
                            placeholder="🔍 พิมพ์ค้นหาหรือเลือกยี่ห้อสินค้า..."
                            onFocus={() => {
                                setOpen(true);
                                setSearch('');
                            }}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setOpen(true);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && open) {
                                    e.preventDefault();
                                    if (filteredBrands.length > 0) {
                                        handleLoad(filteredBrands[0].brand);
                                    }
                                } else if (e.key === 'Escape') {
                                    setOpen(false);
                                }
                            }}
                            className="w-full px-3 py-1.5 pr-8 rounded-lg border border-emerald-200 bg-white text-xs sm:text-sm text-gray-700 outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        {selectedBrand && !open ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setSelectedBrand('');
                                    setSearch('');
                                    setOpen(true);
                                }}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
                                title="ล้างยี่ห้อที่เลือก"
                            >
                                ✕
                            </button>
                        ) : (
                            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-[10px]">
                                ▼
                            </span>
                        )}
                    </div>

                    {open && (
                        <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl z-50 max-h-60 overflow-y-auto">
                            {filteredBrands.length === 0 ? (
                                <div className="px-4 py-4 text-center text-xs text-gray-400">
                                    ไม่พบยี่ห้อที่ค้นหา
                                </div>
                            ) : (
                                filteredBrands.map((opt) => {
                                    const allAdded = opt.remainingCount === 0;
                                    const isSelected = selectedBrand === opt.brand;
                                    return (
                                        <button
                                            key={opt.brand}
                                            type="button"
                                            onClick={() => handleLoad(opt.brand)}
                                            className={`w-full text-left px-3.5 py-2 text-xs sm:text-sm hover:bg-emerald-50 transition-colors flex items-center justify-between gap-2 border-b border-gray-50 last:border-0 ${
                                                isSelected
                                                    ? 'bg-emerald-50/70 text-emerald-700 font-medium'
                                                    : 'text-gray-700'
                                            }`}
                                        >
                                            <span className="truncate">{opt.brand}</span>
                                            <span
                                                className={`text-[11px] shrink-0 px-2 py-0.5 rounded-full ${
                                                    allAdded
                                                        ? 'bg-gray-100 text-gray-400'
                                                        : 'bg-emerald-100/70 text-emerald-700 font-medium'
                                                }`}
                                            >
                                                {allAdded
                                                    ? `ในบิลครบแล้ว (${opt.totalCount})`
                                                    : opt.remainingCount < opt.totalCount
                                                      ? `+${opt.remainingCount} จาก ${opt.totalCount} รายการ`
                                                      : `${opt.totalCount} รายการ`}
                                            </span>
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    )}
                </div>

                {selectedBrand && selectedStats && selectedStats.remainingCount > 0 && (
                    <button
                        type="button"
                        onClick={() => handleLoad(selectedBrand)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 transition-colors shrink-0"
                    >
                        + ดึงเพิ่มอีก {selectedStats.remainingCount} รายการ
                    </button>
                )}

                {zeroQuantityCount > 0 && onClearZeroQuantityRows && (
                    <button
                        type="button"
                        onClick={onClearZeroQuantityRows}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 hover:text-red-600 text-xs font-medium transition-colors ml-auto shrink-0"
                    >
                        🧹 ล้างแถวที่จำนวน = 0 ({zeroQuantityCount})
                    </button>
                )}
            </div>
            <p className="text-[11px] text-emerald-700">
                💡 พิมพ์ค้นหาหรือคลิกเลือกยี่ห้อเพื่อเรียงสินค้าพร้อมตั้งจำนวนและต้นทุนเป็น{' '}
                <strong>0</strong> รอไว้ — กรอกเฉพาะตัวที่นำเข้าได้เลย (รายการที่จำนวนเป็น{' '}
                <strong>0</strong> ระบบจะข้ามให้อัตโนมัติตอนบันทึก)
            </p>
        </div>
    );
}
