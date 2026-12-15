'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createStockAdjustment } from '@/app/actions/stock-adjustments';
import AlertModal from '@/components/AlertModal';

interface Product { id: string; name: string; code: string; unit: string; barcode?: string | null; brand?: string | null }
interface Warehouse { id: string; name: string; isMain?: boolean }

interface AdjustmentItem {
    productId: string;
    productName: string;
    productCode: string;
    productUnit: string;
    warehouseId: string;
    warehouseName: string;
    quantity: number;
    reason: string;
    currentStock: number | null;
}

const REASONS_DECREASE = ['ชำรุด', 'สูญหาย', 'หมดอายุ', 'เสียหายจากน้ำท่วม', 'ตรวจนับขาด', 'อื่นๆ'];
const REASONS_INCREASE = ['ตรวจนับเกิน', 'รับคืนจากลูกค้า', 'ปรับปรุงยอด', 'อื่นๆ'];

function ProductSearchSelect({ products, value, onChange }: {
    products: Product[];
    value: string;
    onChange: (productId: string) => void;
}) {
    const [search, setSearch] = useState('');
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const selected = products.find(p => p.id === value);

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

    return (
        <div ref={ref} className={`relative ${open ? 'z-50' : ''}`}>
            <input
                type="text"
                value={open ? search : (selected ? `${selected.code} - ${selected.name}` : '')}
                placeholder="ค้นหาสินค้า..."
                onFocus={() => { setOpen(true); setSearch(''); }}
                onChange={e => { setSearch(e.target.value); setOpen(true); }}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
            />
            {selected && !open && (
                <button onClick={() => { onChange(''); setSearch(''); }} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs">✕</button>
            )}
            {open && (
                <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-60 overflow-y-auto">
                    {filtered.length === 0 ? (
                        <div className="px-3 py-3 text-sm text-gray-400 text-center">ไม่พบสินค้า</div>
                    ) : (
                        filtered.slice(0, 150).map(p => (
                            <button
                                key={p.id}
                                onClick={() => { onChange(p.id); setOpen(false); setSearch(''); }}
                                className={`w-full text-left px-3 py-2 text-sm hover:bg-emerald-50 transition-colors ${p.id === value ? 'bg-emerald-50 text-emerald-700 font-medium' : 'text-gray-700'}`}
                            >
                                <span className="font-mono text-xs text-gray-400 mr-2">{p.code}</span>
                                {p.name}
                                <span className="text-xs text-gray-400 ml-1">({p.unit})</span>
                            </button>
                        ))
                    )}
                </div>
            )}
        </div>
    );
}

export default function NewStockAdjustmentPage() {
    const router = useRouter();
    const [adjustmentType, setAdjustmentType] = useState<'increase' | 'decrease'>('decrease');
    const [note, setNote] = useState('');
    const [products, setProducts] = useState<Product[]>([]);
    const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
    const [items, setItems] = useState<AdjustmentItem[]>([{
        productId: '', productName: '', productCode: '', productUnit: '',
        warehouseId: '', warehouseName: '',
        quantity: 1, reason: 'ชำรุด', currentStock: null,
    }]);
    const [saving, setSaving] = useState(false);
    const [alertModal, setAlertModal] = useState<{ open: boolean; message: string; type: 'success' | 'error'; title?: string }>({ open: false, message: '', type: 'error' });

    useEffect(() => {
        Promise.all([
            fetch('/api/products?includeInactive=1&lite=1').then(r => r.json()),
            fetch('/api/warehouses').then(r => r.json()),
        ]).then(([p, w]) => {
            setProducts(Array.isArray(p) ? p : []);
            setWarehouses(w);
            if (w.length > 0) {
                const mainWh = w.find((wh: Warehouse) => wh.isMain) || w[0];
                setItems(prev => prev.map(item => ({ ...item, warehouseId: mainWh.id, warehouseName: mainWh.name })));
            }
        });
    }, []);

    // Reset reasons when switching type
    useEffect(() => {
        const defaultReason = adjustmentType === 'decrease' ? 'ชำรุด' : 'ตรวจนับเกิน';
        setItems(prev => prev.map(item => ({ ...item, reason: defaultReason })));
    }, [adjustmentType]);

    const fetchStock = async (productId: string, warehouseId: string, idx: number) => {
        if (!productId || !warehouseId) return;
        try {
            const res = await fetch(`/api/products/${productId}`);
            const data = await res.json();
            const stock = data.productStocks?.find((s: { warehouseId: string; quantity: number }) => s.warehouseId === warehouseId);
            setItems(prev => prev.map((item, i) => i === idx ? { ...item, currentStock: stock?.quantity ?? 0 } : item));
        } catch {
            setItems(prev => prev.map((item, i) => i === idx ? { ...item, currentStock: 0 } : item));
        }
    };

    const addItem = () => {
        const defaultReason = adjustmentType === 'decrease' ? 'ชำรุด' : 'ตรวจนับเกิน';
        const mainWh = warehouses.find(w => w.isMain) || warehouses[0];
        setItems(prev => [...prev, {
            productId: '', productName: '', productCode: '', productUnit: '',
            warehouseId: mainWh?.id || '', warehouseName: mainWh?.name || '',
            quantity: 1, reason: defaultReason, currentStock: null,
        }]);
    };

    const removeItem = (idx: number) => {
        setItems(prev => {
            if (prev.length <= 1) return prev;
            return prev.filter((_, i) => i !== idx);
        });
    };

    const updateItem = (idx: number, field: string, value: unknown) => {
        setItems(prev => prev.map((item, i) => i === idx ? { ...item, [field]: value } : item));
    };

    const handleProductChange = (idx: number, productId: string) => {
        const product = products.find(p => p.id === productId);
        if (product) {
            setItems(prev => {
                const updated = [...prev];
                const warehouseId = updated[idx].warehouseId;
                updated[idx] = { ...updated[idx], productId, productName: product.name, productCode: product.code, productUnit: product.unit, currentStock: null };
                fetchStock(productId, warehouseId, idx);
                return updated;
            });
        } else {
            setItems(prev => prev.map((item, i) => i === idx ? { ...item, productId: '', productName: '', productCode: '', productUnit: '', currentStock: null } : item));
        }
    };

    const handleWarehouseChange = (idx: number, warehouseId: string) => {
        const wh = warehouses.find(w => w.id === warehouseId);
        if (wh) {
            setItems(prev => {
                const updated = [...prev];
                const productId = updated[idx].productId;
                updated[idx] = { ...updated[idx], warehouseId, warehouseName: wh.name, currentStock: null };
                fetchStock(productId, warehouseId, idx);
                return updated;
            });
        }
    };

    const handleSubmit = async () => {
        const validItems = items.filter(i => i.productId && i.warehouseId && i.quantity > 0);
        if (validItems.length === 0) {
            setAlertModal({ open: true, message: 'กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ', type: 'error', title: 'ข้อมูลไม่ครบ' });
            return;
        }

        setSaving(true);
        try {
            let userId = '';
            try {
                const token = document.cookie.split('; ').find(c => c.startsWith('token='))?.split('=')[1];
                if (token) {
                    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token.split('.')[1]), c => c.charCodeAt(0))));
                    userId = payload.userId || '';
                }
            } catch { /* ignore */ }
            const result = await createStockAdjustment({
                adjustmentType,
                note: note.trim() || undefined,
                items: validItems.map(i => ({
                    productId: i.productId,
                    warehouseId: i.warehouseId,
                    quantity: i.quantity,
                    reason: i.reason,
                })),
                userId,
            });
            setAlertModal({
                open: true,
                message: `บันทึกปรับปรุง Stock สำเร็จ\nเลขที่: ${result.adjNumber}`,
                type: 'success',
                title: 'สำเร็จ',
            });
        } catch (error) {
            setAlertModal({ open: true, message: (error as Error).message, type: 'error', title: 'เกิดข้อผิดพลาด' });
        } finally {
            setSaving(false);
        }
    };

    const reasons = adjustmentType === 'decrease' ? REASONS_DECREASE : REASONS_INCREASE;
    const isDecrease = adjustmentType === 'decrease';

    return (
        <div className="animate-fade-in max-w-4xl mx-auto">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
                <div className="flex items-center gap-3">
                    <button onClick={() => router.push('/stock-adjustments')} className="text-gray-400 hover:text-gray-600 text-lg">←</button>
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold text-gray-800">📦 บันทึกปรับปรุง Stock</h1>
                        <p className="text-sm text-gray-500 mt-1">เพิ่มหรือลด stock สินค้ารายตัว</p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => router.push('/stock-adjustments/batch')}
                    className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs sm:text-sm font-medium hover:bg-emerald-100 transition-colors flex items-center gap-1.5 self-start sm:self-auto"
                >
                    📋 สลับไปโหมดตรวจนับด่วนยกหมวด/ยกคลัง →
                </button>
            </div>

            {/* Adjustment Type Toggle */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 mb-6">
                <label className="text-sm font-medium text-gray-600 mb-2 block">ประเภทการปรับปรุง</label>
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={() => setAdjustmentType('increase')}
                        className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all ${!isDecrease
                            ? 'bg-emerald-500 text-white shadow-md shadow-emerald-200'
                            : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                            }`}
                    >
                        📈 เพิ่ม Stock
                    </button>
                    <button
                        type="button"
                        onClick={() => setAdjustmentType('decrease')}
                        className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all ${isDecrease
                            ? 'bg-red-500 text-white shadow-md shadow-red-200'
                            : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                            }`}
                    >
                        📉 ลด Stock
                    </button>
                </div>
            </div>

            {/* Note */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 mb-6">
                <label className="text-sm font-medium text-gray-600 mb-1.5 block">หมายเหตุ (Note)</label>
                <textarea
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                    rows={2}
                    placeholder="หมายเหตุเพิ่มเติม (ถ้ามี)..."
                />
            </div>

            {/* Items */}
            <div className="space-y-4 mb-6">
                {items.map((item, idx) => (
                    <div key={idx} className={`bg-white rounded-xl shadow-md border p-4 sm:p-5 ${isDecrease ? 'border-red-100' : 'border-emerald-100'}`}>
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-semibold text-gray-400">รายการ #{idx + 1}</span>
                            {items.length > 1 && (
                                <button onClick={() => removeItem(idx)} className="text-xs text-red-400 hover:text-red-600">✕ ลบ</button>
                            )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {/* Product — Searchable */}
                            <div>
                                <label className="text-xs text-gray-400 mb-1 block">สินค้า *</label>
                                <ProductSearchSelect
                                    products={products}
                                    value={item.productId}
                                    onChange={(id) => handleProductChange(idx, id)}
                                />
                            </div>
                            {/* Warehouse */}
                            <div>
                                <label className="text-xs text-gray-400 mb-1 block">คลัง *</label>
                                <select
                                    value={item.warehouseId}
                                    onChange={e => handleWarehouseChange(idx, e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                                >
                                    <option value="">เลือกคลัง</option>
                                    {warehouses.map(w => (
                                        <option key={w.id} value={w.id}>{w.name}</option>
                                    ))}
                                </select>
                            </div>
                            {/* Quantity */}
                            <div>
                                <label className="text-xs text-gray-400 mb-1 block">
                                    จำนวน *
                                    {item.currentStock !== null && (
                                        <span className="ml-2 text-emerald-600">(คงเหลือ: {item.currentStock} {item.productUnit})</span>
                                    )}
                                </label>
                                <input
                                    type="number" min={0.0001} step="any" max={isDecrease ? (item.currentStock ?? undefined) : undefined}
                                    value={item.quantity}
                                    onFocus={e => e.target.select()}
                                    onChange={e => updateItem(idx, 'quantity', parseFloat(e.target.value) || 0)}
                                    className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                                />
                            </div>
                            {/* Reason */}
                            <div>
                                <label className="text-xs text-gray-400 mb-1 block">เหตุผล *</label>
                                <select
                                    value={reasons.includes(item.reason) ? item.reason : 'อื่นๆ'}
                                    onChange={e => {
                                        if (e.target.value === 'อื่นๆ') {
                                            updateItem(idx, 'reason', 'อื่นๆ');
                                            updateItem(idx, 'customReason', '');
                                        } else {
                                            updateItem(idx, 'reason', e.target.value);
                                            updateItem(idx, 'customReason', undefined);
                                        }
                                    }}
                                    className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                                >
                                    {reasons.map(r => (
                                        <option key={r} value={r}>{r}</option>
                                    ))}
                                </select>
                            </div>
                            {/* Custom reason */}
                            {(!reasons.includes(item.reason) || item.reason === 'อื่นๆ') && (
                                <div className="sm:col-span-2">
                                    <label className="text-xs text-gray-400 mb-1 block">ระบุเหตุผล</label>
                                    <input
                                        type="text"
                                        placeholder="ระบุเหตุผล..."
                                        value={item.reason === 'อื่นๆ' ? '' : item.reason}
                                        onChange={e => updateItem(idx, 'reason', e.target.value || 'อื่นๆ')}
                                        className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                                    />
                                </div>
                            )}
                        </div>
                        {/* Warning if over stock (decrease only) */}
                        {isDecrease && item.currentStock !== null && item.quantity > item.currentStock && (
                            <div className="mt-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-600">
                                ⚠️ จำนวนที่ตัดมากกว่า stock คงเหลือ ({item.currentStock} {item.productUnit})
                            </div>
                        )}
                    </div>
                ))}
            </div>

            {/* Add Item Button */}
            <button onClick={addItem} className="w-full py-3 rounded-xl border-2 border-dashed border-gray-200 text-gray-400 text-sm font-medium hover:border-emerald-300 hover:text-emerald-500 transition-colors mb-6">
                + เพิ่มรายการ
            </button>

            {/* Submit */}
            <button
                onClick={handleSubmit}
                disabled={saving}
                className={`w-full py-3.5 rounded-xl text-white font-semibold text-base shadow-lg disabled:opacity-50 transition-all ${isDecrease
                    ? 'bg-gradient-to-r from-red-500 to-orange-500 hover:from-red-600 hover:to-orange-600 shadow-red-200'
                    : 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 shadow-emerald-200'
                    }`}
            >
                {saving ? '⏳ กำลังบันทึก...' : (isDecrease ? '📉 บันทึกลด Stock' : '📈 บันทึกเพิ่ม Stock')}
            </button>

            <AlertModal
                open={alertModal.open}
                onClose={() => {
                    setAlertModal(prev => ({ ...prev, open: false }));
                    if (alertModal.type === 'success') router.push('/stock-adjustments');
                }}
                message={alertModal.message}
                type={alertModal.type}
                title={alertModal.title}
            />
        </div>
    );
}
