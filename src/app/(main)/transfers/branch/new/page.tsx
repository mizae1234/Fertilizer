'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createBranchTransfer } from '@/app/actions/branch-transfers';
import AlertModal from '@/components/AlertModal';
import { formatCurrency, roundQty } from '@/lib/utils';
import { useUser } from '@/hooks/useUser';

interface ProductStockInfo {
    warehouseId: string;
    quantity: number;
}

interface ProductOption {
    id: string;
    code: string;
    name: string;
    unit: string;
    cost?: number | string;
    barcode?: string | null;
    brand?: string | null;
    productStocks?: ProductStockInfo[];
}

interface WarehouseOption {
    id: string;
    name: string;
    isMain?: boolean;
}

interface LineItem {
    productId: string;
    quantity: number;
    unitCost: number;
    lotNo: string;
    notes: string;
}

export default function NewBranchTransferPage() {
    const router = useRouter();
    const user = useUser();
    const isAdmin = user?.role === 'ADMIN';

    const [loading, setLoading] = useState(false);
    const [products, setProducts] = useState<ProductOption[]>([]);
    const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
    const [warehouseId, setWarehouseId] = useState('');
    const [branchName, setBranchName] = useState('');
    const [notes, setNotes] = useState('');
    const [items, setItems] = useState<LineItem[]>([
        { productId: '', quantity: 1, unitCost: 0, lotNo: '', notes: '' },
    ]);
    const [itemSearch, setItemSearch] = useState<Record<number, string>>({});
    const [activeSearchIdx, setActiveSearchIdx] = useState<number | null>(null);
    const [alertModal, setAlertModal] = useState<{
        open: boolean;
        message: string;
        type: 'warning' | 'error';
        title?: string;
    }>({ open: false, message: '', type: 'error' });

    useEffect(() => {
        Promise.all([
            fetch('/api/products').then(r => r.json()),
            fetch('/api/warehouses').then(r => r.json()),
        ]).then(([p, w]) => {
            setProducts(Array.isArray(p) ? p : []);
            setWarehouses(Array.isArray(w) ? w : []);
            if (Array.isArray(w) && w.length > 0) {
                const mainWh = w.find((wh: WarehouseOption) => wh.isMain) || w[0];
                setWarehouseId(mainWh.id);
            }
        });
    }, []);

    const getAvailableStock = (product: ProductOption | undefined) => {
        if (!product || !warehouseId) return 0;
        const st = product.productStocks?.find(s => s.warehouseId === warehouseId);
        return roundQty(st?.quantity ?? 0);
    };

    const addItem = () =>
        setItems([...items, { productId: '', quantity: 1, unitCost: 0, lotNo: '', notes: '' }]);

    const removeItem = (idx: number) => {
        if (items.length > 1) {
            setItems(items.filter((_, i) => i !== idx));
        }
    };

    const selectProduct = (idx: number, prod: ProductOption) => {
        const next = [...items];
        next[idx] = {
            ...next[idx],
            productId: prod.id,
            unitCost: Math.round((Number(prod.cost) || 0) * 100) / 100,
        };
        setItems(next);
        setActiveSearchIdx(null);
        setItemSearch(prev => ({ ...prev, [idx]: '' }));
    };

    const updateItem = (idx: number, field: keyof LineItem, value: string | number) => {
        const next = [...items];
        next[idx] = { ...next[idx], [field]: value };
        setItems(next);
    };

    const summary = useMemo(() => {
        let validLines = 0;
        let totalQty = 0;
        let totalCost = 0;
        for (const it of items) {
            if (!it.productId) continue;
            validLines++;
            const q = roundQty(it.quantity || 0);
            totalQty = roundQty(totalQty + q);
            totalCost += q * (Number(it.unitCost) || 0);
        }
        return {
            validLines,
            totalQty,
            totalCost: Math.round(totalCost * 100) / 100,
        };
    }, [items]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!branchName.trim()) {
            setAlertModal({
                open: true,
                message: 'กรุณาระบุชื่อสาขาปลายทางที่ต้องการโอนสินค้าไป',
                type: 'warning',
                title: 'ข้อมูลไม่ครบ',
            });
            return;
        }
        if (!warehouseId) {
            setAlertModal({
                open: true,
                message: 'กรุณาเลือกคลังสินค้าต้นทาง',
                type: 'warning',
                title: 'ข้อมูลไม่ครบ',
            });
            return;
        }
        if (items.some(i => !i.productId || roundQty(i.quantity) <= 0)) {
            setAlertModal({
                open: true,
                message: 'กรุณาเลือกสินค้าและระบุจำนวนมากกว่า 0 ให้ครบทุกรายการ',
                type: 'warning',
                title: 'ข้อมูลไม่ครบ',
            });
            return;
        }

        setLoading(true);
        try {
            const res = await createBranchTransfer({
                branchName: branchName.trim(),
                warehouseId,
                notes: notes.trim() || undefined,
                items: items.map(i => ({
                    productId: i.productId,
                    quantity: i.quantity,
                    ...(isAdmin ? { unitCost: i.unitCost } : {}),
                    lotNo: i.lotNo.trim() || undefined,
                    notes: i.notes.trim() || undefined,
                })),
            });
            router.push(`/transfers/branch/${res.id}`);
        } catch (error) {
            setAlertModal({
                open: true,
                message: (error as Error).message,
                type: 'error',
                title: 'ไม่สามารถบันทึกใบโอนสาขาได้',
            });
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="max-w-4xl mx-auto animate-fade-in">
            <Link
                href="/transfers?tab=branch"
                className="text-sm text-gray-500 hover:text-gray-700 mb-3 inline-flex items-center gap-1"
            >
                ← กลับรายการโอนย้ายต่างสาขา
            </Link>

            <div className="mb-6">
                <h1 className="text-2xl font-bold text-gray-800">🏢 สร้างใบโอนสินค้าไปสาขาอื่น</h1>
                <p className="text-xs sm:text-sm text-gray-500 mt-1">
                    บันทึกใบโอนไปสาขาอื่นในสถานะ <strong className="text-amber-600">รออนุมัติ</strong> (ยังไม่ตัดสต็อกทันที) เพื่อให้ผู้ดูแลระบบ (ADMIN) ตรวจสอบและกดอนุมัติก่อนตัดสต็อกและถอดมูลค่าต้นทุนออกจากคลัง
                </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6">
                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-6 space-y-4">
                    <h2 className="font-semibold text-gray-800">ข้อมูลต้นทางและสาขาปลายทาง</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">
                                จากคลังสินค้า (สาขานี้) <span className="text-rose-500">*</span>
                            </label>
                            <select
                                value={warehouseId}
                                onChange={e => setWarehouseId(e.target.value)}
                                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none text-sm bg-white"
                            >
                                {warehouses.map(w => (
                                    <option key={w.id} value={w.id}>
                                        {w.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">
                                โอนไปสาขาปลายทาง <span className="text-rose-500">*</span>
                            </label>
                            <input
                                type="text"
                                value={branchName}
                                onChange={e => setBranchName(e.target.value)}
                                placeholder="ระบุชื่อสาขาปลายทาง เช่น สาขาหล่มเก่า, สาขาบึงสามพัน..."
                                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none text-sm"
                            />
                        </div>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">หมายเหตุเอกสาร</label>
                        <input
                            type="text"
                            value={notes}
                            onChange={e => setNotes(e.target.value)}
                            placeholder="เช่น โอนสินค้าเติมสต็อกประจำสัปดาห์, ทะเบียนรถขนส่ง..."
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none text-sm"
                        />
                    </div>
                </div>

                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-6">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="font-semibold text-gray-800">รายการสินค้าที่จะโอนออก</h2>
                        <button
                            type="button"
                            onClick={addItem}
                            className="px-3.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-sm font-medium hover:bg-indigo-100"
                        >
                            + เพิ่มรายการ
                        </button>
                    </div>

                    <div className="space-y-3">
                        {items.map((item, idx) => {
                            const selectedProduct = products.find(p => p.id === item.productId);
                            const avail = getAvailableStock(selectedProduct);
                            const lineCost = Math.round(roundQty(item.quantity || 0) * (Number(item.unitCost) || 0) * 100) / 100;
                            const overStock = selectedProduct && roundQty(item.quantity) > avail;

                            return (
                                <div key={idx} className="p-3.5 bg-gray-50 rounded-xl border border-gray-100 space-y-2.5">
                                    <div className="flex flex-wrap sm:flex-nowrap items-end gap-3">
                                        {/* Product Picker */}
                                        <div className={`w-full sm:flex-1 relative ${activeSearchIdx === idx ? 'z-30' : ''}`}>
                                            <label className="block text-xs text-gray-500 mb-1">
                                                สินค้า #{idx + 1}
                                                {selectedProduct && (
                                                    <span className={`ml-2 font-medium ${overStock ? 'text-rose-600' : 'text-emerald-600'}`}>
                                                        (คงเหลือ {avail.toLocaleString()} {selectedProduct.unit})
                                                    </span>
                                                )}
                                            </label>
                                            {selectedProduct ? (
                                                <div className="flex items-center gap-2">
                                                    <div className="flex-1 px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50/70 text-sm text-indigo-900 truncate">
                                                        <span className="font-mono text-xs text-indigo-600 mr-1.5">{selectedProduct.code}</span>
                                                        {selectedProduct.name}
                                                        <span className="text-xs text-indigo-500 ml-1">({selectedProduct.unit})</span>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const next = [...items];
                                                            next[idx] = { ...next[idx], productId: '', unitCost: 0 };
                                                            setItems(next);
                                                            setItemSearch(prev => ({ ...prev, [idx]: '' }));
                                                        }}
                                                        className="text-gray-400 hover:text-rose-500 text-sm px-1.5 py-1"
                                                    >
                                                        ✕
                                                    </button>
                                                </div>
                                            ) : (
                                                <>
                                                    <input
                                                        type="text"
                                                        value={itemSearch[idx] || ''}
                                                        onChange={e => {
                                                            setItemSearch(prev => ({ ...prev, [idx]: e.target.value }));
                                                            setActiveSearchIdx(idx);
                                                        }}
                                                        onFocus={() => setActiveSearchIdx(idx)}
                                                        placeholder="🔍 พิมพ์ชื่อ, รหัส, บาร์โค้ด หรือยี่ห้อสินค้า..."
                                                        className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                                                    />
                                                    {activeSearchIdx === idx && (itemSearch[idx] || '') !== '' && (
                                                        <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-xl max-h-56 overflow-y-auto">
                                                            {(() => {
                                                                const tokens = (itemSearch[idx] || '')
                                                                    .toLowerCase()
                                                                    .trim()
                                                                    .split(/\s+/)
                                                                    .filter(Boolean);
                                                                const matches = products.filter(p => {
                                                                    if (tokens.length === 0) return true;
                                                                    const name = (p.name || '').toLowerCase();
                                                                    const code = (p.code || '').toLowerCase();
                                                                    const barcode = (p.barcode || '').toLowerCase();
                                                                    const brand = (p.brand || '').toLowerCase();
                                                                    return tokens.every(t => {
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
                                                                if (matches.length === 0) {
                                                                    return (
                                                                        <p className="px-3 py-3 text-sm text-gray-400 text-center">
                                                                            ไม่พบสินค้า
                                                                        </p>
                                                                    );
                                                                }
                                                                return matches.slice(0, 40).map(p => {
                                                                    const pAvail = getAvailableStock(p);
                                                                    return (
                                                                        <button
                                                                            key={p.id}
                                                                            type="button"
                                                                            onClick={() => selectProduct(idx, p)}
                                                                            className="w-full text-left px-3 py-2 hover:bg-indigo-50 text-sm border-b border-gray-50 last:border-0 flex items-center justify-between gap-2"
                                                                        >
                                                                            <div className="truncate">
                                                                                <span className="font-mono text-xs text-gray-400 mr-1.5">
                                                                                    {p.code}
                                                                                </span>
                                                                                <span className="text-gray-800">{p.name}</span>
                                                                                <span className="text-xs text-gray-400 ml-1">({p.unit})</span>
                                                                            </div>
                                                                            <span
                                                                                className={`text-xs font-medium shrink-0 ${
                                                                                    pAvail > 0 ? 'text-emerald-600' : 'text-rose-500'
                                                                                }`}
                                                                            >
                                                                                คงเหลือ {pAvail}
                                                                            </span>
                                                                        </button>
                                                                    );
                                                                });
                                                            })()}
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </div>

                                        {/* Quantity */}
                                        <div className="w-28 shrink-0">
                                            <label className="block text-xs text-gray-500 mb-1">จำนวนที่โอน</label>
                                            <input
                                                type="number"
                                                step="any"
                                                min={0.0001}
                                                value={item.quantity}
                                                onFocus={e => e.target.select()}
                                                onChange={e => updateItem(idx, 'quantity', parseFloat(e.target.value) || 0)}
                                                className={`w-full px-3 py-2 rounded-lg border bg-white text-sm text-right outline-none focus:ring-2 focus:ring-indigo-500 ${
                                                    overStock ? 'border-rose-400 text-rose-600 font-semibold' : 'border-gray-200'
                                                }`}
                                            />
                                        </div>

                                        {/* Unit Cost (ADMIN) */}
                                        {isAdmin && (
                                            <div className="w-36 shrink-0">
                                                <label className="block text-xs text-gray-500 mb-1">ต้นทุน/หน่วย (฿)</label>
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    min={0}
                                                    value={item.unitCost}
                                                    onFocus={e => e.target.select()}
                                                    onChange={e => updateItem(idx, 'unitCost', parseFloat(e.target.value) || 0)}
                                                    className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm text-right outline-none focus:ring-2 focus:ring-indigo-500"
                                                />
                                            </div>
                                        )}

                                        {/* Remove line */}
                                        {items.length > 1 && (
                                            <button
                                                type="button"
                                                onClick={() => removeItem(idx)}
                                                className="pb-2 text-rose-400 hover:text-rose-600 text-sm shrink-0"
                                                title="ลบรายการ"
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </div>

                                    {/* Optional Lot / Item Note + Line Total Cost */}
                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                                        <div className="flex flex-wrap items-center gap-2 flex-1">
                                            <input
                                                type="text"
                                                value={item.lotNo}
                                                onChange={e => updateItem(idx, 'lotNo', e.target.value)}
                                                placeholder="Lot (ถ้ามี)"
                                                className="w-32 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                                            />
                                            <input
                                                type="text"
                                                value={item.notes}
                                                onChange={e => updateItem(idx, 'notes', e.target.value)}
                                                placeholder="หมายเหตุรายการ (ถ้ามี)"
                                                className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                                            />
                                        </div>
                                        {isAdmin && selectedProduct && (
                                            <div className="text-right text-gray-600">
                                                ต้นทุนออก:{' '}
                                                <strong className="text-indigo-700">{formatCurrency(lineCost)}</strong>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Footer Summary */}
                    <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3 text-sm">
                        <div className="text-gray-600">
                            รวม <strong>{summary.validLines}</strong> รายการ • จำนวนรวม{' '}
                            <strong>{summary.totalQty.toLocaleString()}</strong> หน่วย
                        </div>
                        {isAdmin && (
                            <div className="text-gray-800">
                                มูลค่าต้นทุนที่โอนออกรวม:{' '}
                                <strong className="text-lg text-indigo-700">{formatCurrency(summary.totalCost)}</strong>
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex gap-3">
                    <button
                        type="button"
                        onClick={() => router.push('/transfers?tab=branch')}
                        className="flex-1 px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-medium text-sm hover:bg-gray-50"
                    >
                        ยกเลิก
                    </button>
                    <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 text-white font-medium text-sm hover:from-indigo-600 hover:to-violet-700 shadow-md shadow-indigo-200 disabled:opacity-50"
                    >
                        {loading ? 'กำลังบันทึกใบโอน...' : '💾 บันทึกใบโอนไปสาขาอื่น (รอ Admin อนุมัติ)'}
                    </button>
                </div>
            </form>

            <AlertModal
                open={alertModal.open}
                onClose={() => setAlertModal(prev => ({ ...prev, open: false }))}
                message={alertModal.message}
                type={alertModal.type}
                title={alertModal.title}
            />
        </div>
    );
}
