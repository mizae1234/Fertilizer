'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { createGoodsReceive } from '@/app/actions/goods-receive';
import AlertModal from '@/components/AlertModal';
import GrDiscountField from '@/components/goods-receive/GrDiscountField';
import GrBillSummaryCard from '@/components/goods-receive/GrBillSummaryCard';
import GrBrandBulkLoader from '@/components/goods-receive/GrBrandBulkLoader';
import {
    computeGrBillTotals,
    computeEffectiveGrItemUnitCost,
    resolveDiscountInputToFields,
    type DiscountMode,
} from '@/lib/gr-discount-math';
import { formatCurrency } from '@/lib/utils';
import { useUser } from '@/hooks/useUser';

interface Vendor { id: string; name: string; phone: string | null }
interface Product { id: string; name: string; code: string; unit: string; barcode?: string | null; brand?: string | null }
interface Warehouse { id: string; name: string; isMain?: boolean }
interface LineItem {
    productId: string;
    productName: string;
    productCode: string;
    warehouseId: string;
    quantity: number;
    unitCost: number;
    discountMode: DiscountMode;
    discountInput: string;
    lotNo: string;
    mfgDate?: string;
    expDate?: string;
}

// ── Searchable Vendor Picker ──────────────────────────────
function VendorPicker({
    vendors,
    value,
    onChange,
}: {
    vendors: Vendor[];
    value: string;
    onChange: (vendorId: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const ref = useRef<HTMLDivElement>(null);
    const selected = vendors.find(v => v.id === value);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const q = search.toLowerCase().trim();
    const filtered = vendors.filter(v => {
        if (!q) return true;
        return v.name.toLowerCase().includes(q) || (v.phone || '').toLowerCase().includes(q);
    });

    return (
        <div ref={ref} className={`relative ${open ? 'z-50' : ''}`}>
            <div className="relative">
                <input
                    type="text"
                    value={open ? search : (selected ? `${selected.name}${selected.phone ? ` (${selected.phone})` : ''}` : '')}
                    placeholder="🔍 พิมพ์ค้นหาผู้ขาย/โรงงาน/บริษัท..."
                    onFocus={() => { setOpen(true); setSearch(''); }}
                    onChange={e => { setSearch(e.target.value); setOpen(true); }}
                    className="w-full px-3 sm:px-4 py-2.5 pr-8 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm bg-white"
                />
                {selected && !open ? (
                    <button
                        type="button"
                        onClick={() => { onChange(''); setSearch(''); setOpen(true); }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
                        title="ล้างค่า"
                    >
                        ✕
                    </button>
                ) : (
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs">▼</span>
                )}
            </div>

            {open && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl z-50 max-h-60 overflow-y-auto">
                    {filtered.length === 0 ? (
                        <div className="px-4 py-4 text-center text-sm text-gray-400">ไม่พบผู้ขาย/โรงงาน/บริษัท</div>
                    ) : (
                        filtered.map(v => (
                            <button
                                key={v.id}
                                type="button"
                                onClick={() => { onChange(v.id); setOpen(false); setSearch(''); }}
                                className={`w-full text-left px-3.5 py-2.5 text-sm hover:bg-emerald-50 transition-colors flex items-center justify-between gap-2 ${
                                    value === v.id ? 'bg-emerald-50 text-emerald-700 font-medium' : 'text-gray-700'
                                }`}
                            >
                                <span className="truncate">{v.name}</span>
                                {v.phone && <span className="text-xs text-gray-400 shrink-0">{v.phone}</span>}
                            </button>
                        ))
                    )}
                </div>
            )}
        </div>
    );
}

// ── Searchable Product Picker ─────────────────────────────
function ProductPicker({
    products,
    value,
    onChange,
}: {
    products: Product[];
    value: string;
    onChange: (productId: string, product: Product) => void;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const ref = useRef<HTMLDivElement>(null);

    // Close on outside click
    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const searchTokens = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const filtered = products.filter(p => {
        if (searchTokens.length === 0) return true;
        const name = (p.name || '').toLowerCase();
        const code = (p.code || '').toLowerCase();
        const barcode = (p.barcode || '').toLowerCase();
        const brand = (p.brand || '').toLowerCase();
        return searchTokens.every(t => {
            const padded = /^\d+$/.test(t) ? t.padStart(5, '0') : t;
            return name.includes(t) || code.includes(t) || code.includes(padded) || barcode.includes(t) || brand.includes(t);
        });
    });

    const selected = products.find(p => p.id === value);

    return (
        <div ref={ref} className={`relative ${open ? 'z-50' : ''}`}>
            <button
                type="button"
                onClick={() => { setOpen(!open); setSearch(''); }}
                className="w-full px-3 py-2 sm:py-2.5 rounded-lg border border-gray-200 text-sm bg-white text-left flex items-center justify-between gap-2 hover:border-gray-300 transition-colors"
            >
                <span className={selected ? 'text-gray-800 truncate' : 'text-gray-400 truncate'}>
                    {selected ? `${selected.code} - ${selected.name}` : 'เลือกสินค้า'}
                </span>
                <svg className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
            </button>

            {open && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl z-50 overflow-hidden">
                    {/* Search */}
                    <div className="p-2 border-b border-gray-100">
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="🔍 ค้นหาสินค้า..."
                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                            autoFocus
                        />
                    </div>
                    {/* List */}
                    <div className="max-h-52 overflow-y-auto">
                        {filtered.length === 0 ? (
                            <div className="px-4 py-6 text-center text-sm text-gray-400">ไม่พบสินค้า</div>
                        ) : (
                            filtered.map(p => (
                                <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => { onChange(p.id, p); setOpen(false); }}
                                    className={`w-full text-left px-3 py-2.5 text-sm hover:bg-emerald-50 transition-colors flex items-center gap-2 ${value === p.id ? 'bg-emerald-50 text-emerald-700 font-medium' : 'text-gray-700'
                                        }`}
                                >
                                    {value === p.id && (
                                        <svg className="w-4 h-4 text-emerald-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                        </svg>
                                    )}
                                    <span className="font-mono text-xs text-gray-400 shrink-0 w-14">{p.code}</span>
                                    <span className="truncate">{p.name}</span>
                                    <span className="text-xs text-gray-400 ml-auto shrink-0">({p.unit})</span>
                                </button>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

// ── Main Page ─────────────────────────────────────────────
export default function NewGoodsReceivePage() {
    const router = useRouter();
    const user = useUser();

    useEffect(() => {
        if (user) {
            const hasAccess = user.role === 'ADMIN' || user.allowedMenus?.includes('/goods-receive');
            if (!hasAccess) {
                router.push('/');
            }
        }
    }, [user, router]);

    const [loading, setLoading] = useState(false);
    const [vendors, setVendors] = useState<Vendor[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

    const [vendorId, setVendorId] = useState('');
    const [poNumber, setPoNumber] = useState('');
    const [receivedDate, setReceivedDate] = useState(new Date().toISOString().slice(0, 10));
    const [notes, setNotes] = useState('');
    const [billDiscountMode, setBillDiscountMode] = useState<DiscountMode>('AMOUNT');
    const [billDiscount, setBillDiscount] = useState('');
    const [vatRate, setVatRate] = useState<number>(0);
    const [defaultWarehouseId, setDefaultWarehouseId] = useState('');
    const [alertModal, setAlertModal] = useState<{ open: boolean; message: string; type: 'success' | 'error' | 'warning' | 'info'; title?: string }>({ open: false, message: '', type: 'info' });
    const showAlert = useCallback((message: string, type: 'success' | 'error' | 'warning' | 'info' = 'info', title?: string) => {
        setAlertModal({ open: true, message, type, title });
    }, []);
    const [items, setItems] = useState<LineItem[]>([]);

    useEffect(() => {
        Promise.all([
            fetch('/api/vendors').then(r => r.json()),
            fetch('/api/products').then(r => r.json()),
            fetch('/api/warehouses').then(r => r.json()),
        ]).then(([v, p, w]) => {
            setVendors(v);
            setProducts(p);
            setWarehouses(w);
            if (w.length > 0) {
                const mainWh = w.find((wh: Warehouse) => wh.isMain) || w[0];
                setDefaultWarehouseId(mainWh.id);
                setItems(prev => prev.map(it => it.warehouseId ? it : { ...it, warehouseId: mainWh.id }));
            }
        });
    }, []);

    const addItem = () => {
        setItems([...items, {
            productId: '', productName: '', productCode: '',
            warehouseId: defaultWarehouseId, quantity: 1, unitCost: 0,
            discountMode: 'AMOUNT', discountInput: '',
            lotNo: '', mfgDate: '', expDate: '',
        }]);
    };

    const removeItem = (idx: number) => {
        setItems(items.filter((_, i) => i !== idx));
    };

    const updateItem = (idx: number, field: keyof LineItem, value: string | number) => {
        const updated = [...items];
        updated[idx] = { ...updated[idx], [field]: value };
        setItems(updated);
    };

    const handleProductSelect = (idx: number, productId: string, product: Product) => {
        const updated = [...items];
        updated[idx] = {
            ...updated[idx],
            productId,
            productName: product.name,
            productCode: product.code,
        };
        setItems(updated);
    };

    const existingProductIds = new Set(items.map(i => i.productId).filter(Boolean));
    const zeroQuantityCount = items.filter(i => i.productId && (!i.quantity || i.quantity <= 0)).length;

    const handleLoadBrandProducts = (brandProducts: Product[], brandName: string) => {
        if (!defaultWarehouseId && warehouses.length === 0) {
            showAlert('ไม่พบคลังสินค้าในระบบ', 'warning', 'แจ้งเตือน');
            return;
        }
        const whId = defaultWarehouseId || (warehouses.find(wh => wh.isMain) || warehouses[0])?.id || '';
        if (brandProducts.length === 0) {
            showAlert(`สินค้ายี่ห้อ "${brandName}" อยู่ในรายการครบทุกตัวแล้ว`, 'info', 'แจ้งเตือน');
            return;
        }
        const newRows: LineItem[] = brandProducts.map(p => ({
            productId: p.id,
            productName: p.name,
            productCode: p.code,
            warehouseId: whId,
            quantity: 0,
            unitCost: 0,
            discountMode: 'AMOUNT',
            discountInput: '',
            lotNo: '',
            mfgDate: '',
            expDate: '',
        }));
        setItems(prev => [...prev.filter(i => i.productId), ...newRows]);
    };

    const handleClearZeroQuantityRows = () => {
        setItems(prev => prev.filter(i => !i.productId || i.quantity > 0));
    };

    const normalizedItems = items.map(item => {
        const lineGross = Math.max(0, Math.round(item.quantity * item.unitCost * 100) / 100);
        const { amount, percent } = resolveDiscountInputToFields(item.discountMode, item.discountInput, lineGross);
        return {
            ...item,
            itemDiscount: amount,
            itemDiscountPercent: percent,
        };
    });
    const preBillSubtotal = normalizedItems.reduce(
        (sum, item) => sum + Math.max(0, Math.round(item.quantity * item.unitCost * 100) / 100 - item.itemDiscount),
        0
    );
    const resolvedBillDisc = resolveDiscountInputToFields(billDiscountMode, billDiscount, preBillSubtotal);
    const billTotals = computeGrBillTotals(
        normalizedItems,
        resolvedBillDisc.amount,
        resolvedBillDisc.percent,
        vatRate
    );

    // Per-product blended cost across multi-line entries in the same GR (e.g., 10 paid @ 50 + 3 freebies @ 0 => 38.46)
    const multiLineProductStats = (() => {
        const map = new Map<string, { lineCount: number; totalQty: number; totalNetValue: number }>();
        normalizedItems.forEach((it) => {
            if (!it.productId || !it.quantity || it.quantity <= 0) return;
            const unitNet = computeEffectiveGrItemUnitCost(it, billTotals.discountRatio);
            const cur = map.get(it.productId);
            if (cur) {
                cur.lineCount += 1;
                cur.totalQty = Math.round((cur.totalQty + it.quantity) * 10000) / 10000;
                cur.totalNetValue += it.quantity * unitNet;
            } else {
                map.set(it.productId, {
                    lineCount: 1,
                    totalQty: it.quantity,
                    totalNetValue: it.quantity * unitNet,
                });
            }
        });
        return map;
    })();

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!vendorId) { showAlert('กรุณาเลือกผู้ขาย/โรงงาน/บริษัท', 'warning', 'ข้อมูลไม่ครบ'); return; }
        const validItems = normalizedItems.filter(i => i.productId && i.warehouseId && i.quantity > 0);
        if (validItems.length === 0) { showAlert('กรุณาระบุจำนวนสินค้าที่นำเข้ามากกว่า 0 อย่างน้อย 1 รายการ', 'warning', 'ข้อมูลไม่ครบ'); return; }

        const validPreBillSub = validItems.reduce(
            (sum, i) => sum + Math.max(0, Math.round(i.quantity * i.unitCost * 100) / 100 - i.itemDiscount),
            0
        );
        const validBillDisc = resolveDiscountInputToFields(billDiscountMode, billDiscount, validPreBillSub);
        const submitTotals = computeGrBillTotals(validItems, validBillDisc.amount, validBillDisc.percent, vatRate);

        setLoading(true);
        try {
            const token = document.cookie.split(';').find(c => c.trim().startsWith('token='))?.split('=')[1];
            if (!token) { router.push('/login'); return; }
            const payload = JSON.parse(atob(token.split('.')[1]));

            await createGoodsReceive({
                vendorId,
                poNumber: poNumber || undefined,
                receivedDate,
                notes: notes || undefined,
                discount: submitTotals.discount,
                discountPercent: submitTotals.discountPercent,
                vatRate: submitTotals.vatRate,
                items: validItems.map(i => ({
                    productId: i.productId,
                    warehouseId: i.warehouseId,
                    quantity: i.quantity,
                    unitCost: i.unitCost,
                    itemDiscount: i.itemDiscount,
                    itemDiscountPercent: i.itemDiscountPercent,
                    lotNo: i.lotNo || undefined,
                    mfgDate: i.mfgDate || undefined,
                    expDate: i.expDate || undefined,
                })),
                userId: payload.userId,
            });
            router.push('/goods-receive');
        } catch (error) {
            console.error(error);
            const msg = (error as Error).message;
            if (msg.includes('ไม่พบผู้ใช้งาน') || msg.includes('เข้าสู่ระบบ')) {
                showAlert('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'error', 'เกิดข้อผิดพลาด');
                setTimeout(() => router.push('/login'), 2000);
            } else {
                showAlert(msg || 'ไม่สามารถบันทึกรายการได้ กรุณาลองใหม่อีกครั้ง', 'error', 'เกิดข้อผิดพลาด');
            }
        } finally {
            setLoading(false);
        }
    };

    if (!user) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }

    return (
        <div className="animate-fade-in max-w-7xl mx-auto">
            <h1 className="text-xl sm:text-2xl font-bold text-gray-800 mb-6">บันทึกนำเข้าสินค้า</h1>

            <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-6">
                {/* Vendor + Default Warehouse */}
                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 relative z-20">
                    <h2 className="text-sm font-semibold text-gray-700 mb-3 sm:mb-4">ข้อมูลทั่วไป</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">ผู้ขาย/โรงงาน/บริษัท *</label>
                            <VendorPicker
                                vendors={vendors}
                                value={vendorId}
                                onChange={(id) => setVendorId(id)}
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">
                                📦 คลังรับสินค้าหลัก *
                            </label>
                            <select
                                value={defaultWarehouseId}
                                onChange={(e) => {
                                    const newWh = e.target.value;
                                    setDefaultWarehouseId(newWh);
                                    // Update all items that haven't been individually overridden
                                    setItems(items.map(item => ({ ...item, warehouseId: newWh })));
                                }}
                                className="w-full px-3 sm:px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm bg-white font-medium"
                                required
                            >
                                <option value="">-- เลือกคลัง --</option>
                                {warehouses.map(w => (
                                    <option key={w.id} value={w.id}>{w.name}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mt-3 sm:mt-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">📅 วันที่รับสินค้า *</label>
                            <input
                                type="date"
                                value={receivedDate}
                                onChange={(e) => setReceivedDate(e.target.value)}
                                className="w-full px-3 sm:px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">เลขที่ PO</label>
                            <input
                                type="text"
                                value={poNumber}
                                onChange={(e) => setPoNumber(e.target.value)}
                                className="w-full px-3 sm:px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                                placeholder="PO-XXXX (ถ้ามี)"
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">หมายเหตุ</label>
                            <input
                                type="text"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                className="w-full px-3 sm:px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                                placeholder="สั่งผ่าน LINE, เลขอ้างอิง ฯลฯ"
                            />
                        </div>
                    </div>
                </div>

                {/* Items */}
                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 relative z-10">
                    <div className="flex items-center justify-between mb-3 sm:mb-4">
                        <div>
                            <h2 className="text-sm font-semibold text-gray-700">รายการสินค้า</h2>
                            {items.length > 0 && (
                                <p className="text-xs text-gray-400 mt-0.5">
                                    ทั้งหมด {items.length} แถว
                                    {zeroQuantityCount > 0 && (
                                        <span className="ml-1.5 text-emerald-600 font-medium">
                                            • กรอกจำนวนแล้ว {items.filter(i => i.productId && i.quantity > 0).length} รายการ
                                        </span>
                                    )}
                                </p>
                            )}
                        </div>
                        <button type="button" onClick={addItem} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors">
                            + เพิ่มรายการ
                        </button>
                    </div>

                    <GrBrandBulkLoader
                        products={products}
                        existingProductIds={existingProductIds}
                        zeroQuantityCount={zeroQuantityCount}
                        onLoadBrandProducts={handleLoadBrandProducts}
                        onClearZeroQuantityRows={handleClearZeroQuantityRows}
                    />

                    {items.length === 0 ? (
                        <div className="text-center py-10 border-2 border-dashed border-gray-200 rounded-xl">
                            <p className="text-3xl mb-2">📦</p>
                            <p className="text-sm text-gray-400 mb-3">ยังไม่มีรายการ</p>
                            <button type="button" onClick={addItem}
                                className="px-4 py-2 rounded-xl text-sm font-medium bg-emerald-500 text-white hover:bg-emerald-600 transition-colors shadow-md shadow-emerald-200">
                                + เพิ่มรายการสินค้า
                            </button>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {items.map((item, idx) => {
                                const isCustomWarehouse = item.warehouseId !== defaultWarehouseId;
                                const lineCalc = billTotals.lines[idx];
                                const netUnitCost = computeEffectiveGrItemUnitCost(normalizedItems[idx], billTotals.discountRatio);
                                const hasAnyDiscountOnLine = lineCalc.itemDiscount > 0 || (billTotals.discount > 0 && item.unitCost > 0);
                                const isZeroSkipRow = Boolean(item.productId && (!item.quantity || item.quantity <= 0));
                                return (
                                    <div
                                        key={idx}
                                        className={`p-3 sm:p-4 rounded-xl space-y-2.5 transition-colors ${
                                            isZeroSkipRow
                                                ? 'bg-gray-50/60 border border-dashed border-gray-200 opacity-75'
                                                : 'bg-gray-50 border border-emerald-100/80'
                                        }`}
                                    >
                                        {/* ─── Desktop: clean 2-level row ─── */}
                                        <div className="hidden sm:block space-y-2">
                                            <div className="flex items-start gap-3">
                                                <div className="flex-1 min-w-0">
                                                    <label className="block text-xs text-gray-500 mb-1">สินค้า</label>
                                                    <ProductPicker
                                                        products={products}
                                                        value={item.productId}
                                                        onChange={(pid, product) => handleProductSelect(idx, pid, product)}
                                                    />
                                                </div>
                                                <div className="w-24 lg:w-28 shrink-0">
                                                    <label className="block text-xs text-gray-500 mb-1">จำนวน</label>
                                                    <input
                                                        type="number"
                                                        value={item.quantity}
                                                        onChange={(e) => updateItem(idx, 'quantity', parseFloat(e.target.value) || 0)}
                                                        onFocus={(e) => e.target.select()}
                                                        className={`w-full px-3 py-2 rounded-lg border text-sm text-right tabular-nums bg-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                                            item.quantity > 0 ? 'border-emerald-300 font-semibold text-emerald-800' : 'border-gray-200 text-gray-500'
                                                        }`}
                                                        min="0"
                                                        step="any"
                                                    />
                                                </div>
                                                {user?.role === 'ADMIN' && (
                                                    <>
                                                        <div className="w-32 lg:w-36 shrink-0">
                                                            <label className="block text-xs text-gray-500 mb-1">ต้นทุน/หน่วย</label>
                                                            <input
                                                                type="number"
                                                                value={item.unitCost}
                                                                onChange={(e) => updateItem(idx, 'unitCost', parseFloat(e.target.value) || 0)}
                                                                onFocus={(e) => e.target.select()}
                                                                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm text-right tabular-nums font-medium bg-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                                min="0"
                                                                step="0.01"
                                                            />
                                                        </div>
                                                        <div className="w-40 lg:w-44 shrink-0">
                                                            <label className="block text-xs text-amber-600 font-medium mb-1">ส่วนลดรวมรายการ</label>
                                                            <GrDiscountField
                                                                variant="item"
                                                                mode={item.discountMode}
                                                                value={item.discountInput}
                                                                baseAmount={lineCalc.lineGross}
                                                                onModeChange={(m) => updateItem(idx, 'discountMode', m)}
                                                                onValueChange={(v) => updateItem(idx, 'discountInput', v)}
                                                            />
                                                        </div>
                                                    </>
                                                )}
                                                <div className="w-36 lg:w-44 shrink-0">
                                                    <label className="block text-xs text-gray-500 mb-1">เข้าคลัง</label>
                                                    <select
                                                        value={item.warehouseId}
                                                        onChange={(e) => updateItem(idx, 'warehouseId', e.target.value)}
                                                        className={`w-full px-2.5 py-2 rounded-lg border text-sm bg-white ${isCustomWarehouse
                                                            ? 'border-orange-300 text-orange-700 font-medium'
                                                            : 'border-gray-200 text-gray-600'
                                                            }`}
                                                    >
                                                        {warehouses.map(w => (
                                                            <option key={w.id} value={w.id}>{w.name}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <button type="button" onClick={() => removeItem(idx)}
                                                    className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0 mt-5"
                                                    title="ลบรายการ">
                                                    🗑️
                                                </button>
                                            </div>

                                            {/* Secondary info row: Lot No., วันผลิต, วันหมดอายุ */}
                                            <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-gray-200/50 text-xs">
                                                <div className="flex items-center gap-1.5 w-40">
                                                    <span className="shrink-0 text-gray-400 font-medium">Lot:</span>
                                                    <input
                                                        type="text"
                                                        value={item.lotNo}
                                                        onChange={(e) => updateItem(idx, 'lotNo', e.target.value)}
                                                        className="w-full px-2 py-1 rounded-md border border-gray-200 text-xs bg-white"
                                                        placeholder="LOT-xxx"
                                                    />
                                                </div>
                                                <div className="flex items-center gap-1.5 w-48">
                                                    <span className="shrink-0 text-gray-500 font-medium">📅 วันผลิต:</span>
                                                    <input
                                                        type="date"
                                                        value={item.mfgDate || ''}
                                                        onChange={(e) => updateItem(idx, 'mfgDate', e.target.value)}
                                                        className="w-full px-2 py-1 rounded-md border border-gray-200 text-xs bg-white text-gray-700"
                                                    />
                                                </div>
                                                <div className="flex items-center gap-1.5 w-48">
                                                    <span className="shrink-0 text-gray-500 font-medium">⏳ วันหมดอายุ:</span>
                                                    <input
                                                        type="date"
                                                        value={item.expDate || ''}
                                                        onChange={(e) => updateItem(idx, 'expDate', e.target.value)}
                                                        className="w-full px-2 py-1 rounded-md border border-gray-200 text-xs bg-white text-gray-700"
                                                    />
                                                </div>
                                                {user?.role === 'ADMIN' && item.quantity > 0 && (
                                                    <div className="ml-auto text-right">
                                                        {lineCalc.itemDiscount > 0 && (
                                                            <span className="text-gray-400 line-through mr-1.5 tabular-nums">
                                                                {formatCurrency(lineCalc.lineGross)}
                                                            </span>
                                                        )}
                                                        <span className="text-gray-400">รวม: </span>
                                                        <span className="font-semibold text-gray-800 tabular-nums">
                                                            {formatCurrency(lineCalc.lineAfterItemDiscount)}
                                                        </span>
                                                        {hasAnyDiscountOnLine && (
                                                            <span className="ml-2 text-[11px] text-emerald-600 font-medium tabular-nums">
                                                                (ทุนสุทธิ {formatCurrency(netUnitCost)}/หน่วย)
                                                            </span>
                                                        )}
                                                        {(() => {
                                                            const st = multiLineProductStats.get(item.productId);
                                                            if (!st || st.lineCount <= 1 || st.totalQty <= 0) return null;
                                                            const blended = Math.round((st.totalNetValue / st.totalQty) * 100) / 100;
                                                            return (
                                                                <span className="ml-2 text-[11px] text-teal-700 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded font-medium tabular-nums">
                                                                    เฉลี่ยรวมในบิล ({st.totalQty} หน่วย): {formatCurrency(blended)}/หน่วย
                                                                </span>
                                                            );
                                                        })()}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* ─── Mobile: stacked ─── */}
                                        <div className="sm:hidden space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-semibold text-gray-400">#{idx + 1}</span>
                                                <button type="button" onClick={() => removeItem(idx)}
                                                    className="text-xs text-red-400 hover:text-red-600 hover:bg-red-50 px-2 py-1 rounded-lg transition-colors">
                                                    🗑️ ลบ
                                                </button>
                                            </div>
                                            <div>
                                                <label className="block text-xs text-gray-500 mb-1">สินค้า</label>
                                                <ProductPicker
                                                    products={products}
                                                    value={item.productId}
                                                    onChange={(pid, product) => handleProductSelect(idx, pid, product)}
                                                />
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="block text-xs text-gray-500 mb-1">จำนวน</label>
                                                    <input
                                                        type="number"
                                                        value={item.quantity}
                                                        onChange={(e) => updateItem(idx, 'quantity', parseFloat(e.target.value) || 0)}
                                                        onFocus={(e) => e.target.select()}
                                                        className={`w-full px-3 py-2.5 rounded-lg border text-sm text-right tabular-nums bg-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                                            item.quantity > 0 ? 'border-emerald-300 font-semibold text-emerald-800' : 'border-gray-200 text-gray-500'
                                                        }`}
                                                        min="0"
                                                        step="any"
                                                    />
                                                </div>
                                                {user?.role === 'ADMIN' && (
                                                    <div>
                                                        <label className="block text-xs text-gray-500 mb-1">ต้นทุน/หน่วย</label>
                                                        <input
                                                            type="number"
                                                            value={item.unitCost}
                                                            onChange={(e) => updateItem(idx, 'unitCost', parseFloat(e.target.value) || 0)}
                                                            onFocus={(e) => e.target.select()}
                                                            className="w-full px-3 py-2.5 rounded-lg border border-gray-200 text-sm text-right tabular-nums font-medium bg-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            min="0"
                                                            step="0.01"
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                            {user?.role === 'ADMIN' && (
                                                <div>
                                                    <label className="block text-xs text-amber-600 font-medium mb-1">ส่วนลดรวมรายการ</label>
                                                    <GrDiscountField
                                                        variant="item"
                                                        mode={item.discountMode}
                                                        value={item.discountInput}
                                                        baseAmount={lineCalc.lineGross}
                                                        onModeChange={(m) => updateItem(idx, 'discountMode', m)}
                                                        onValueChange={(v) => updateItem(idx, 'discountInput', v)}
                                                    />
                                                </div>
                                            )}
                                            <div className="flex items-center gap-2">
                                                <label className="text-xs text-gray-400 shrink-0">เข้าคลัง:</label>
                                                <select
                                                    value={item.warehouseId}
                                                    onChange={(e) => updateItem(idx, 'warehouseId', e.target.value)}
                                                    className={`flex-1 px-2 py-1.5 rounded-lg border text-xs bg-white min-w-0 ${isCustomWarehouse
                                                        ? 'border-orange-300 text-orange-700 font-medium'
                                                        : 'border-gray-200 text-gray-600'
                                                        }`}
                                                >
                                                    {warehouses.map(w => (
                                                        <option key={w.id} value={w.id}>{w.name}</option>
                                                    ))}
                                                </select>
                                                {isCustomWarehouse && (
                                                    <button type="button"
                                                        onClick={() => updateItem(idx, 'warehouseId', defaultWarehouseId)}
                                                        className="text-[10px] text-orange-500 hover:text-orange-700 shrink-0">
                                                        รีเซ็ต
                                                    </button>
                                                )}
                                            </div>
                                            <div>
                                                <label className="block text-xs text-gray-500 mb-1">Lot No.</label>
                                                <input
                                                    type="text"
                                                    value={item.lotNo}
                                                    onChange={(e) => updateItem(idx, 'lotNo', e.target.value)}
                                                    className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white"
                                                    placeholder="LOT-xxx"
                                                />
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="block text-xs text-gray-500 mb-1">📅 วันผลิต</label>
                                                    <input
                                                        type="date"
                                                        value={item.mfgDate || ''}
                                                        onChange={(e) => updateItem(idx, 'mfgDate', e.target.value)}
                                                        className="w-full px-2 py-1.5 rounded-lg border border-gray-200 text-xs bg-white text-gray-700"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs text-gray-500 mb-1">⏳ วันหมดอายุ</label>
                                                    <input
                                                        type="date"
                                                        value={item.expDate || ''}
                                                        onChange={(e) => updateItem(idx, 'expDate', e.target.value)}
                                                        className="w-full px-2 py-1.5 rounded-lg border border-gray-200 text-xs bg-white text-gray-700"
                                                    />
                                                </div>
                                            </div>
                                            {user?.role === 'ADMIN' && item.quantity > 0 && item.unitCost > 0 && (
                                                <div className="mt-2 pt-2 border-t border-gray-200/50 text-right space-y-0.5">
                                                    <div>
                                                        {lineCalc.itemDiscount > 0 && (
                                                            <span className="text-xs text-gray-400 line-through mr-1.5 tabular-nums">
                                                                {formatCurrency(lineCalc.lineGross)}
                                                            </span>
                                                        )}
                                                        <span className="text-xs text-gray-400">รวม: </span>
                                                        <span className="text-sm font-semibold text-gray-700 tabular-nums">
                                                            {formatCurrency(lineCalc.lineAfterItemDiscount)}
                                                        </span>
                                                    </div>
                                                    {hasAnyDiscountOnLine && (
                                                        <p className="text-[11px] text-emerald-600 font-medium tabular-nums">
                                                            ทุนสุทธิ {formatCurrency(netUnitCost)}/หน่วย
                                                        </p>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}

                            {/* Add another item button */}
                            <button type="button" onClick={addItem}
                                className="w-full py-2.5 rounded-xl border-2 border-dashed border-gray-200 text-sm text-gray-400 hover:border-emerald-300 hover:text-emerald-600 transition-colors">
                                + เพิ่มรายการ
                            </button>
                        </div>
                    )}

                    {/* Total & Bill Discount */}
                    {user?.role === 'ADMIN' && items.length > 0 && (
                        <div className="mt-4 pt-4 border-t border-gray-100 flex justify-end">
                            <GrBillSummaryCard
                                editable
                                totals={billTotals}
                                billDiscountMode={billDiscountMode}
                                billDiscountValue={billDiscount}
                                onBillDiscountModeChange={setBillDiscountMode}
                                onBillDiscountValueChange={setBillDiscount}
                                vatRate={vatRate}
                                onVatRateChange={setVatRate}
                            />
                        </div>
                    )}
                </div>

                {/* Actions */}
                <div className="flex gap-3">
                    <button
                        type="button"
                        onClick={() => router.back()}
                        className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-medium text-sm hover:bg-gray-50"
                    >
                        ยกเลิก
                    </button>
                    <button
                        type="submit"
                        disabled={loading || items.length === 0}
                        className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-medium text-sm hover:from-emerald-600 hover:to-teal-600 shadow-md shadow-emerald-200 disabled:opacity-50"
                    >
                        {loading ? 'กำลังบันทึก...' : 'บันทึกรับสินค้า'}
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
