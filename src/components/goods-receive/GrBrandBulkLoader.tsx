'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface BrandLoadableProduct {
    id: string;
    code: string;
    name: string;
    unit: string;
    barcode?: string | null;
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
 * that opens a checklist Popup Modal allowing the user to tick specific products
 * of that brand and pull them into the GR item list with `quantity = 0` and `unitCost = 0`.
 */
export default function GrBrandBulkLoader<T extends BrandLoadableProduct>({
    products,
    existingProductIds,
    zeroQuantityCount,
    onLoadBrandProducts,
    onClearZeroQuantityRows,
}: GrBrandBulkLoaderProps<T>) {
    const [selectedBrand, setSelectedBrand] = useState('');
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [brandSearch, setBrandSearch] = useState('');

    // Popup modal state
    const [modalOpen, setModalOpen] = useState(false);
    const [modalSearch, setModalSearch] = useState('');
    const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setDropdownOpen(false);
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
        const tokens = brandSearch.toLowerCase().trim().split(/\s+/).filter(Boolean);
        if (tokens.length === 0) return brandOptions;
        return brandOptions.filter((opt) => {
            const hay = opt.brand.toLowerCase();
            return tokens.every((t) => hay.includes(t));
        });
    }, [brandOptions, brandSearch]);

    // All products belonging to the currently active brand
    const brandProducts = useMemo(() => {
        const cleanBrand = selectedBrand.trim().toLowerCase();
        if (!cleanBrand) return [];
        return products
            .filter((p) => (p.brand || '').trim().toLowerCase() === cleanBrand)
            .sort((a, b) => a.code.localeCompare(b.code, 'th'));
    }, [products, selectedBrand]);

    // Filtered products inside the Popup Modal
    const filteredModalProducts = useMemo(() => {
        const tokens = modalSearch.toLowerCase().trim().split(/\s+/).filter(Boolean);
        if (tokens.length === 0) return brandProducts;
        return brandProducts.filter((p) => {
            const name = (p.name || '').toLowerCase();
            const code = (p.code || '').toLowerCase();
            const barcode = (p.barcode || '').toLowerCase();
            return tokens.every((t) => {
                const padded = /^\d+$/.test(t) ? t.padStart(5, '0') : t;
                return (
                    name.includes(t) ||
                    code.includes(t) ||
                    code.includes(padded) ||
                    barcode.includes(t)
                );
            });
        });
    }, [brandProducts, modalSearch]);

    const selectableFilteredProducts = useMemo(
        () => filteredModalProducts.filter((p) => !existingProductIds.has(p.id)),
        [filteredModalProducts, existingProductIds]
    );

    if (brandOptions.length === 0) return null;

    const openBrandModal = (brandToOpen: string) => {
        const cleanBrand = brandToOpen.trim();
        if (!cleanBrand) return;
        setSelectedBrand(cleanBrand);
        setDropdownOpen(false);
        setBrandSearch('');
        setModalSearch('');
        setCheckedIds(new Set());
        setModalOpen(true);
    };

    const toggleProduct = (productId: string) => {
        if (existingProductIds.has(productId)) return;
        setCheckedIds((prev) => {
            const next = new Set(prev);
            if (next.has(productId)) {
                next.delete(productId);
            } else {
                next.add(productId);
            }
            return next;
        });
    };

    const handleSelectAllFiltered = () => {
        setCheckedIds((prev) => {
            const next = new Set(prev);
            for (const p of selectableFilteredProducts) {
                next.add(p.id);
            }
            return next;
        });
    };

    const handleClearSelection = () => {
        setCheckedIds(new Set());
    };

    const handleConfirmSelection = () => {
        const chosen = brandProducts.filter(
            (p) => checkedIds.has(p.id) && !existingProductIds.has(p.id)
        );
        if (chosen.length === 0) return;
        onLoadBrandProducts(chosen, selectedBrand);
        setModalOpen(false);
        setCheckedIds(new Set());
    };

    const selectedStats = brandOptions.find((o) => o.brand === selectedBrand);
    const allFilteredChecked =
        selectableFilteredProducts.length > 0 &&
        selectableFilteredProducts.every((p) => checkedIds.has(p.id));

    return (
        <>
            <div
                className={`mb-4 p-3 sm:p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-100 space-y-2 relative ${
                    dropdownOpen ? 'z-40' : 'z-20'
                }`}
            >
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-emerald-800 shrink-0">
                        🏷️ ค้นหาตามยี่ห้อ:
                    </span>

                    {/* Searchable Brand Picker */}
                    <div ref={containerRef} className="relative flex-1 min-w-[220px] sm:max-w-sm">
                        <div className="relative">
                            <input
                                type="text"
                                value={
                                    dropdownOpen
                                        ? brandSearch
                                        : selectedBrand
                                          ? `${selectedBrand}${selectedStats ? ` (${selectedStats.totalCount} รายการ)` : ''}`
                                          : ''
                                }
                                placeholder="🔍 พิมพ์ค้นหาหรือเลือกยี่ห้อสินค้า..."
                                onFocus={() => {
                                    setDropdownOpen(true);
                                    setBrandSearch('');
                                }}
                                onChange={(e) => {
                                    setBrandSearch(e.target.value);
                                    setDropdownOpen(true);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && dropdownOpen) {
                                        e.preventDefault();
                                        if (filteredBrands.length > 0) {
                                            openBrandModal(filteredBrands[0].brand);
                                        }
                                    } else if (e.key === 'Escape') {
                                        setDropdownOpen(false);
                                    }
                                }}
                                className="w-full px-3 py-1.5 pr-8 rounded-lg border border-emerald-200 bg-white text-xs sm:text-sm text-gray-700 outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                            {selectedBrand && !dropdownOpen ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedBrand('');
                                        setBrandSearch('');
                                        setDropdownOpen(true);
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

                        {dropdownOpen && (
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
                                                onClick={() => openBrandModal(opt.brand)}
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
                                                          ? `เลือกได้อีก ${opt.remainingCount}/${opt.totalCount}`
                                                          : `${opt.totalCount} รายการ`}
                                                </span>
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        )}
                    </div>

                    {selectedBrand && (
                        <button
                            type="button"
                            onClick={() => openBrandModal(selectedBrand)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 transition-colors shrink-0 cursor-pointer"
                        >
                            ☑️ เลือกสินค้าในยี่ห้อนี้
                            {selectedStats && selectedStats.remainingCount > 0
                                ? ` (${selectedStats.remainingCount})`
                                : ''}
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
                    💡 เลือกยี่ห้อเพื่อเปิดหน้าต่าง <strong>ติ๊กเลือกเฉพาะสินค้าที่จะรับเข้า</strong>{' '}
                    (รายการที่ดึงลงมาจะตั้งจำนวนและต้นทุนเป็น <strong>0</strong> รอให้คีย์รับเข้า)
                </p>
            </div>

            {/* Popup Modal for Ticking Products in Selected Brand */}
            {modalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4"
                    onClick={() => setModalOpen(false)}
                >
                    <div
                        className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden animate-fade-in"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 bg-emerald-50/70 flex items-center justify-between gap-3">
                            <div>
                                <h3 className="text-sm sm:text-base font-bold text-emerald-900">
                                    🏷️ เลือกสินค้ายี่ห้อ &ldquo;{selectedBrand}&rdquo;
                                </h3>
                                <p className="text-xs text-emerald-700 mt-0.5">
                                    ทั้งหมด {brandProducts.length} รายการ · ติ๊กเลือกสินค้าที่ต้องการนำเข้าบิล
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setModalOpen(false)}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-white/80 text-lg leading-none"
                            >
                                ✕
                            </button>
                        </div>

                        {/* Search + Select All Controls */}
                        <div className="px-4 sm:px-5 py-3 border-b border-gray-100 bg-gray-50/60 space-y-2.5">
                            <div className="relative">
                                <input
                                    type="text"
                                    value={modalSearch}
                                    onChange={(e) => setModalSearch(e.target.value)}
                                    placeholder="🔍 พิมพ์ค้นหารหัส หรือ ชื่อสินค้าในยี่ห้อนี้..."
                                    className="w-full px-3.5 py-2 pr-8 rounded-xl border border-gray-200 bg-white text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                                    autoFocus
                                />
                                {modalSearch && (
                                    <button
                                        type="button"
                                        onClick={() => setModalSearch('')}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
                                    >
                                        ✕
                                    </button>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={
                                            allFilteredChecked
                                                ? handleClearSelection
                                                : handleSelectAllFiltered
                                        }
                                        disabled={selectableFilteredProducts.length === 0}
                                        className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-white text-emerald-700 font-medium hover:bg-emerald-50 disabled:opacity-40 cursor-pointer"
                                    >
                                        {allFilteredChecked
                                            ? 'ยกเลิกที่เลือกทั้งหมด'
                                            : `☑️ เลือกทั้งหมดที่แสดง (${selectableFilteredProducts.length})`}
                                    </button>
                                    {checkedIds.size > 0 && !allFilteredChecked && (
                                        <button
                                            type="button"
                                            onClick={handleClearSelection}
                                            className="px-2.5 py-1 rounded-lg text-gray-500 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                                        >
                                            ล้างที่เลือก
                                        </button>
                                    )}
                                </div>
                                <span className="font-semibold text-emerald-700 bg-emerald-100/80 px-2.5 py-1 rounded-full">
                                    เลือกแล้ว {checkedIds.size} รายการ
                                </span>
                            </div>
                        </div>

                        {/* Product Checklist */}
                        <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
                            {filteredModalProducts.length === 0 ? (
                                <div className="py-12 text-center text-sm text-gray-400">
                                    ไม่พบสินค้าที่ตรงกับคำค้นหา
                                </div>
                            ) : (
                                filteredModalProducts.map((p) => {
                                    const alreadyInBill = existingProductIds.has(p.id);
                                    const isChecked = checkedIds.has(p.id);
                                    return (
                                        <label
                                            key={p.id}
                                            className={`flex items-center gap-3 px-4 sm:px-5 py-2.5 transition-colors select-none ${
                                                alreadyInBill
                                                    ? 'bg-gray-50/80 opacity-60 cursor-not-allowed'
                                                    : isChecked
                                                      ? 'bg-emerald-50/70 hover:bg-emerald-50 cursor-pointer'
                                                      : 'hover:bg-gray-50 cursor-pointer'
                                            }`}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={alreadyInBill || isChecked}
                                                disabled={alreadyInBill}
                                                onChange={() => toggleProduct(p.id)}
                                                className="w-4 h-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
                                            />
                                            <span className="font-mono text-xs text-gray-400 w-16 shrink-0">
                                                {p.code}
                                            </span>
                                            <span className="text-sm text-gray-800 font-medium flex-1 min-w-0 truncate">
                                                {p.name}
                                            </span>
                                            <span className="text-xs text-gray-400 shrink-0">
                                                ({p.unit})
                                            </span>
                                            {alreadyInBill && (
                                                <span className="text-[11px] font-medium bg-gray-200/80 text-gray-600 px-2 py-0.5 rounded-full shrink-0">
                                                    มีในบิลแล้ว
                                                </span>
                                            )}
                                        </label>
                                    );
                                })
                            )}
                        </div>

                        {/* Footer */}
                        <div className="px-4 sm:px-5 py-3.5 border-t border-gray-100 bg-gray-50 flex flex-wrap items-center justify-between gap-2.5">
                            <span className="text-[11px] text-gray-500">
                                ดึงลงตารางโดยตั้ง จำนวน = 0, ต้นทุน = 0 รอคีย์รับเข้า
                            </span>
                            <div className="flex items-center gap-2 ml-auto">
                                <button
                                    type="button"
                                    onClick={() => setModalOpen(false)}
                                    className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-gray-600 text-xs sm:text-sm font-medium hover:bg-gray-50"
                                >
                                    ยกเลิก
                                </button>
                                <button
                                    type="button"
                                    disabled={checkedIds.size === 0}
                                    onClick={handleConfirmSelection}
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold shadow-sm disabled:opacity-40 transition-colors cursor-pointer"
                                >
                                    + นำเข้าบิล ({checkedIds.size} รายการ)
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
