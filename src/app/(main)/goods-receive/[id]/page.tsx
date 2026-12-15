'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { updateGoodsReceive, approveGoodsReceive, rejectGoodsReceive, deleteGoodsReceive, updateGoodsReceivePayment, cancelGoodsReceive } from '@/app/actions/goods-receive';
import StatusBadge from '@/components/StatusBadge';
import ConfirmModal from '@/components/ConfirmModal';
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
import { formatCurrency, formatDate, formatDateTime, roundQty } from '@/lib/utils';
import { useUser } from '@/hooks/useUser';
import PrintGoodsReceiveButton from './PrintGoodsReceiveButton';

interface Vendor { id: string; name: string; phone: string | null; lineId: string | null }
interface Product { id: string; name: string; code: string; unit: string; barcode?: string | null; brand?: string | null; costMethod?: string | null; }
interface Warehouse { id: string; name: string; isMain?: boolean }

interface GRItem {
    id?: string;
    productId: string;
    productName: string;
    productCode: string;
    productUnit: string;
    warehouseId: string;
    warehouseName: string;
    quantity: number;
    unitCost: number;
    discountMode: DiscountMode;
    discountInput: string;
    lotNo: string;
    mfgDate?: string;
    expDate?: string;
}

interface GRDetail {
    id: string;
    grNumber: string;
    poNumber: string | null;
    vendorId: string;
    status: string;
    discount?: number | string;
    discountPercent?: number | string | null;
    vatRate?: number | string;
    vatAmount?: number | string;
    totalAmount: number | string;
    notes: string | null;
    receivedDate: string;
    createdAt: string;
    cancelledAt?: string | null;
    cancelReason?: string | null;
    goodsPaid: boolean;
    shippingPaid: boolean;
    shippingCost: number | string;
    unloadingPaid: boolean;
    unloadingCost: number | string;
    vendor: Vendor;
    createdBy: { name: string };
    cancelledBy?: { name: string } | null;
    items: {
        id: string;
        productId: string;
        warehouseId: string;
        quantity: number;
        unitCost: number | string;
        itemDiscount?: number | string;
        itemDiscountPercent?: number | string | null;
        totalCost: number | string;
        lotNo: string | null;
        mfgDate?: string | null;
        expDate?: string | null;
        product: {
            name: string;
            code: string;
            unit: string;
            costMethod?: string | null;
            productStocks?: { warehouseId: string; quantity: number }[];
        };
        warehouse: { name: string };
    }[];
}

function GRProductPicker({
    products,
    value,
    onChange,
}: {
    products: Product[];
    value: string;
    onChange: (productId: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const ref = useRef<HTMLDivElement>(null);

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
                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm bg-white text-left flex items-center justify-between gap-2 hover:border-gray-300 transition-colors"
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
                    <div className="p-2 border-b border-gray-100">
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="🔍 พิมพ์ชื่อ, รหัส, ยี่ห้อ..."
                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                            autoFocus
                        />
                    </div>
                    <div className="max-h-56 overflow-y-auto">
                        {filtered.length === 0 ? (
                            <div className="px-4 py-6 text-center text-sm text-gray-400">ไม่พบสินค้า</div>
                        ) : (
                            filtered.slice(0, 100).map(p => (
                                <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => { onChange(p.id); setOpen(false); }}
                                    className={`w-full text-left px-3 py-2.5 text-sm hover:bg-emerald-50 transition-colors flex items-center gap-2 border-b border-gray-50 last:border-0 ${
                                        value === p.id ? 'bg-emerald-50 text-emerald-700 font-medium' : 'text-gray-700'
                                    }`}
                                >
                                    <span className="font-mono text-xs text-gray-400 shrink-0 w-14">{p.code}</span>
                                    <span className="truncate flex-1">{p.name}</span>
                                    <span className="text-xs text-gray-400 shrink-0">({p.unit})</span>
                                </button>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

export default function GoodsReceiveDetailPage() {
    const params = useParams();
    const router = useRouter();
    const id = params.id as string;
    const user = useUser();

    const [gr, setGr] = useState<GRDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [actionLoading, setActionLoading] = useState('');

    // Editable fields
    const [vendorId, setVendorId] = useState('');
    const [poNumber, setPoNumber] = useState('');
    const [receivedDate, setReceivedDate] = useState('');
    const [notes, setNotes] = useState('');
    const [billDiscountMode, setBillDiscountMode] = useState<DiscountMode>('AMOUNT');
    const [billDiscount, setBillDiscount] = useState('');
    const [vatRate, setVatRate] = useState<number>(0);
    const [items, setItems] = useState<GRItem[]>([]);
    const [vendorSearchText, setVendorSearchText] = useState('');
    const [showVendorDropdown, setShowVendorDropdown] = useState(false);

    // Payment tracking
    const [goodsPaid, setGoodsPaid] = useState(false);
    const [shippingPaid, setShippingPaid] = useState(false);
    const [shippingCost, setShippingCost] = useState('');
    const [unloadingPaid, setUnloadingPaid] = useState(false);
    const [unloadingCost, setUnloadingCost] = useState('');
    const [paymentSaving, setPaymentSaving] = useState(false);

    // Lookup data
    const [vendors, setVendors] = useState<Vendor[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

    // Modals
    const [showApprove, setShowApprove] = useState(false);
    const [costMethodOverrides, setCostMethodOverrides] = useState<Record<string, string>>({});
    const [showReject, setShowReject] = useState(false);
    const [showDelete, setShowDelete] = useState(false);
    const [showCancelModal, setShowCancelModal] = useState(false);
    const [cancelReason, setCancelReason] = useState('');
    const [alertModal, setAlertModal] = useState<{ open: boolean; message: string; type: 'success' | 'error' | 'warning'; title?: string }>({ open: false, message: '', type: 'error' });

    const showAlert = useCallback((message: string, type: 'success' | 'error' | 'warning' = 'error', title?: string) => {
        setAlertModal({ open: true, message, type, title });
    }, []);

    const isPending = gr?.status === 'PENDING';
    const isCancelled = gr?.status === 'CANCELLED';

    const applyDetailToEditableState = useCallback((data: GRDetail) => {
        const hasBillPct = data.discountPercent != null && Number(data.discountPercent) > 0;
        setBillDiscountMode(hasBillPct ? 'PERCENT' : 'AMOUNT');
        setBillDiscount(
            hasBillPct
                ? String(Number(data.discountPercent))
                : Number(data.discount) > 0
                    ? String(Number(data.discount))
                    : ''
        );
        setVatRate(Number(data.vatRate) > 0 ? Number(data.vatRate) : 0);
        setItems(data.items.map(item => {
            const hasItemPct = item.itemDiscountPercent != null && Number(item.itemDiscountPercent) > 0;
            return {
                id: item.id,
                productId: item.productId,
                productName: item.product.name,
                productCode: item.product.code,
                productUnit: item.product.unit,
                warehouseId: item.warehouseId,
                warehouseName: item.warehouse.name,
                quantity: item.quantity,
                unitCost: Number(item.unitCost),
                discountMode: hasItemPct ? 'PERCENT' : 'AMOUNT',
                discountInput: hasItemPct
                    ? String(Number(item.itemDiscountPercent))
                    : Number(item.itemDiscount) > 0
                        ? String(Number(item.itemDiscount))
                        : '',
                lotNo: item.lotNo || '',
                mfgDate: item.mfgDate ? new Date(item.mfgDate).toISOString().split('T')[0] : '',
                expDate: item.expDate ? new Date(item.expDate).toISOString().split('T')[0] : '',
            };
        }));
    }, []);

    // Fetch GR data
    useEffect(() => {
        fetch(`/api/goods-receive/${id}`)
            .then(r => r.json())
            .then((data: GRDetail) => {
                setGr(data);
                setVendorId(data.vendorId);
                setPoNumber(data.poNumber || '');
                setReceivedDate(data.receivedDate ? new Date(data.receivedDate).toISOString().split('T')[0] : '');
                setNotes(data.notes || '');
                applyDetailToEditableState(data);
                setGoodsPaid(data.goodsPaid || false);
                setShippingPaid(data.shippingPaid || false);
                setShippingCost(Number(data.shippingCost) ? String(Number(data.shippingCost)) : '');
                setUnloadingPaid(data.unloadingPaid || false);
                setUnloadingCost(Number(data.unloadingCost) ? String(Number(data.unloadingCost)) : '');
                setVendorSearchText(data.vendor?.name || '');
                setLoading(false);
            });
    }, [id, applyDetailToEditableState]);

    // Fetch lookup data
    useEffect(() => {
        if (!isPending) return;
        Promise.all([
            fetch('/api/vendors').then(r => r.json()),
            fetch('/api/products').then(r => r.json()),
            fetch('/api/warehouses').then(r => r.json()),
        ]).then(([v, p, w]) => {
            setVendors(v);
            setProducts(p);
            setWarehouses(w);
        });
    }, [isPending]);

    // Item helpers
    const addItem = () => {
        const mainWh = warehouses.find(w => w.isMain) || warehouses[0];
        setItems([
            ...items,
            {
                productId: '',
                productName: '',
                productCode: '',
                productUnit: '',
                warehouseId: mainWh?.id || '',
                warehouseName: mainWh?.name || '',
                quantity: 1,
                unitCost: 0,
                discountMode: 'AMOUNT',
                discountInput: '',
                lotNo: '',
                mfgDate: '',
                expDate: '',
            },
        ]);
    };

    const removeItem = (idx: number) => {
        if (items.length > 1) setItems(items.filter((_, i) => i !== idx));
    };

    const updateItem = (idx: number, field: string, value: string | number) => {
        const newItems = [...items];
        if (field === 'productId') {
            const product = products.find(p => p.id === value);
            newItems[idx] = { ...newItems[idx], productId: value as string, productName: product?.name || '', productCode: product?.code || '', productUnit: product?.unit || '' };
        } else if (field === 'warehouseId') {
            const wh = warehouses.find(w => w.id === value);
            newItems[idx] = { ...newItems[idx], warehouseId: value as string, warehouseName: wh?.name || '' };
        } else {
            newItems[idx] = { ...newItems[idx], [field]: value };
        }
        setItems(newItems);
    };

    const normalizedPendingItems = items.map(item => {
        const lineGross = Math.max(0, Math.round(item.quantity * item.unitCost * 100) / 100);
        const { amount, percent } = resolveDiscountInputToFields(item.discountMode, item.discountInput, lineGross);
        return {
            ...item,
            itemDiscount: amount,
            itemDiscountPercent: percent,
        };
    });
    const pendingPreBillSubtotal = normalizedPendingItems.reduce(
        (sum, i) => sum + Math.max(0, Math.round(i.quantity * i.unitCost * 100) / 100 - i.itemDiscount),
        0
    );
    const resolvedPendingBillDisc = resolveDiscountInputToFields(
        billDiscountMode,
        billDiscount,
        pendingPreBillSubtotal
    );
    const existingProductIds = new Set(items.map(i => i.productId).filter(Boolean));
    const zeroQuantityCount = items.filter(i => i.productId && (!i.quantity || i.quantity <= 0)).length;

    const handleLoadBrandProducts = (brandProducts: Product[], brandName: string) => {
        const defaultWh = warehouses.find(w => w.isMain) || warehouses[0];
        if (!defaultWh) return;
        if (brandProducts.length === 0) {
            showAlert(`สินค้ายี่ห้อ "${brandName}" อยู่ในรายการครบทุกตัวแล้ว`, 'warning', 'แจ้งเตือน');
            return;
        }
        const newRows: GRItem[] = brandProducts.map(p => ({
            productId: p.id,
            productName: p.name,
            productCode: p.code,
            productUnit: p.unit,
            warehouseId: items[0]?.warehouseId || defaultWh.id,
            warehouseName: items[0]?.warehouseName || defaultWh.name,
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
        setItems(prev => {
            const kept = prev.filter(i => !i.productId || i.quantity > 0);
            return kept.length > 0 ? kept : prev.slice(0, 1);
        });
    };

    const pendingBillTotals = computeGrBillTotals(
        normalizedPendingItems,
        resolvedPendingBillDisc.amount,
        resolvedPendingBillDisc.percent,
        vatRate
    );
    const total = pendingBillTotals.netTotalAmount;

    const buildPendingUpdatePayload = () => {
        const validItems = normalizedPendingItems.filter(i => i.productId && i.warehouseId && i.quantity > 0);
        if (validItems.length === 0) return null;
        const validPreBillSub = validItems.reduce(
            (sum, i) => sum + Math.max(0, Math.round(i.quantity * i.unitCost * 100) / 100 - i.itemDiscount),
            0
        );
        const validBillDisc = resolveDiscountInputToFields(billDiscountMode, billDiscount, validPreBillSub);
        const submitTotals = computeGrBillTotals(validItems, validBillDisc.amount, validBillDisc.percent, vatRate);

        return {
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
        };
    };

    // Save changes
    const handleSave = async () => {
        if (!vendorId) { showAlert('กรุณาเลือกผู้ขาย', 'warning', 'ข้อมูลไม่ครบ'); return; }
        const payload = buildPendingUpdatePayload();
        if (!payload) { showAlert('กรุณาเพิ่มรายการสินค้า', 'warning', 'ข้อมูลไม่ครบ'); return; }

        setSaving(true);
        try {
            const updated = await updateGoodsReceive(id, payload);
            if (updated) {
                const serialized: GRDetail = JSON.parse(JSON.stringify(updated));
                setGr(serialized);
                applyDetailToEditableState(serialized);
            }
            showAlert('บันทึกการแก้ไขเรียบร้อย', 'success', 'สำเร็จ');
        } catch (error) {
            showAlert((error as Error).message || 'ไม่สามารถบันทึกได้', 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setSaving(false);
        }
    };

    // Approve
    const handleApprove = async () => {
        if (!vendorId) { showAlert('กรุณาเลือกผู้ขาย', 'warning', 'ข้อมูลไม่ครบ'); setShowApprove(false); return; }
        const payload = buildPendingUpdatePayload();
        if (!payload) { showAlert('กรุณาเพิ่มรายการสินค้า', 'warning', 'ข้อมูลไม่ครบ'); setShowApprove(false); return; }

        setActionLoading('approve');
        try {
            // บันทึกการแก้ไขก่อนอนุมัติ
            await updateGoodsReceive(id, payload);

            await approveGoodsReceive(id, Object.keys(costMethodOverrides).length > 0 ? costMethodOverrides : undefined);
            router.push('/goods-receive');
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setActionLoading('');
            setShowApprove(false);
        }
    };

    // Reject
    const handleReject = async () => {
        setActionLoading('reject');
        try {
            await rejectGoodsReceive(id);
            router.push('/goods-receive');
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setActionLoading('');
            setShowReject(false);
        }
    };

    // Delete
    const handleDelete = async () => {
        setActionLoading('delete');
        try {
            await deleteGoodsReceive(id);
            router.push('/goods-receive');
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setActionLoading('');
            setShowDelete(false);
        }
    };

    // Cancel approved GR & reverse stock
    const handleCancelApproved = async () => {
        const clean = cancelReason.trim();
        if (!clean) {
            showAlert('กรุณาระบุเหตุผลการยกเลิกใบรับสินค้า', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }
        setActionLoading('cancel');
        try {
            const updated = await cancelGoodsReceive(id, clean);
            if (updated) {
                setGr(JSON.parse(JSON.stringify(updated)));
            }
            setShowCancelModal(false);
            setCancelReason('');
            showAlert('ยกเลิกใบรับสินค้าและหักสต็อกคืนเรียบร้อยแล้ว', 'success', 'ยกเลิกสำเร็จ');
        } catch (error) {
            showAlert((error as Error).message || 'ไม่สามารถยกเลิกใบรับสินค้าได้', 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setActionLoading('');
        }
    };

    useEffect(() => {
        if (user) {
            const hasAccess = user.role === 'ADMIN' || user.allowedMenus?.includes('/goods-receive');
            if (!hasAccess) {
                router.push('/');
            }
        }
    }, [user, router]);

    if (!user || loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }

    const hasAccess = user.role === 'ADMIN' || user.allowedMenus?.includes('/goods-receive');
    if (!hasAccess) return null;

    if (!gr) return null;

    const selectedVendor = vendors.find(v => v.id === vendorId) || gr.vendor;

    const cancelStockPreview = (() => {
        const map = new Map<string, {
            key: string;
            productCode: string;
            productName: string;
            unit: string;
            warehouseName: string;
            currentQty: number;
            deductQty: number;
            afterQty: number;
        }>();
        for (const item of gr.items) {
            const key = `${item.productId}_${item.warehouseId}`;
            const itemQty = roundQty(item.quantity);
            const existing = map.get(key);
            if (existing) {
                existing.deductQty = roundQty(existing.deductQty + itemQty);
                existing.afterQty = roundQty(existing.currentQty - existing.deductQty);
            } else {
                const stockEntry = item.product.productStocks?.find(ps => ps.warehouseId === item.warehouseId);
                const currentQty = roundQty(stockEntry?.quantity ?? 0);
                map.set(key, {
                    key,
                    productCode: item.product.code,
                    productName: item.product.name,
                    unit: item.product.unit,
                    warehouseName: item.warehouse.name,
                    currentQty,
                    deductQty: itemQty,
                    afterQty: roundQty(currentQty - itemQty),
                });
            }
        }
        return Array.from(map.values());
    })();
    const hasNegativeAfterCancel = cancelStockPreview.some(p => p.afterQty < 0);

    return (
        <div className="animate-fade-in max-w-7xl mx-auto">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 relative z-30">
                <div>
                    <div className="flex items-center gap-2">
                        <h1 className={`text-xl sm:text-2xl font-bold ${isCancelled ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{gr.grNumber}</h1>
                        <StatusBadge status={gr.status} />
                    </div>
                    <p className="text-xs sm:text-sm text-gray-500 mt-1">
                        สร้างโดย {gr.createdBy.name} • {formatDate(gr.createdAt)}
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {gr.status === 'APPROVED' && user?.role === 'ADMIN' && (
                        <button
                            type="button"
                            onClick={() => {
                                setCancelReason('');
                                setShowCancelModal(true);
                            }}
                            disabled={actionLoading !== ''}
                            className="px-4 py-2 rounded-lg bg-red-50 text-red-600 border border-red-200 text-sm font-medium hover:bg-red-100 disabled:opacity-50 transition-colors"
                        >
                            ❌ ยกเลิกใบรับสินค้า
                        </button>
                    )}
                    <PrintGoodsReceiveButton id={id} />
                    <button onClick={() => router.push('/goods-receive')} className="px-4 py-2 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50">
                        ← กลับ
                    </button>
                </div>
            </div>

            {/* Cancellation Audit Log Banner */}
            {isCancelled && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 sm:p-5 mb-4 sm:mb-6 flex items-start gap-3">
                    <span className="text-2xl leading-none mt-0.5">🚫</span>
                    <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-red-700">ใบรับสินค้านี้ถูกยกเลิกและหักสต็อกคืนออกจากคลังแล้ว</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-red-600 mt-1">
                            {gr.cancelledBy?.name && <span>ผู้ยกเลิก: <strong>{gr.cancelledBy.name}</strong></span>}
                            {gr.cancelledAt && <span>เวลาที่ยกเลิก: <strong>{formatDateTime(gr.cancelledAt)}</strong></span>}
                        </div>
                        {gr.cancelReason && (
                            <div className="mt-2 px-3 py-2 rounded-lg bg-white/80 border border-red-100 text-xs text-gray-700">
                                <span className="font-semibold text-red-700">เหตุผลการยกเลิก: </span>
                                {gr.cancelReason}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Vendor & Header Info */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-4 sm:mb-6 relative z-20">
                <h2 className="text-sm font-semibold text-gray-700 mb-4">ข้อมูลเอกสาร</h2>
                {isPending ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="text-xs text-gray-500 mb-1 block">ผู้ขาย</label>
                            <div className="relative">
                                <input
                                    type="text"
                                    placeholder="ค้นหาผู้ขาย..."
                                    value={vendorSearchText}
                                    onChange={e => {
                                        setVendorSearchText(e.target.value);
                                        setVendorId('');
                                        setShowVendorDropdown(true);
                                    }}
                                    onFocus={() => setShowVendorDropdown(true)}
                                    onBlur={() => setTimeout(() => setShowVendorDropdown(false), 200)}
                                    className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                                />
                                {showVendorDropdown && (
                                    <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-xl max-h-60 overflow-y-auto">
                                        {vendors.filter(v => v.name.toLowerCase().includes(vendorSearchText.toLowerCase()) || (v.phone && v.phone.includes(vendorSearchText))).map(v => (
                                            <button key={v.id} type="button"
                                                className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-emerald-50 transition-colors"
                                                onClick={() => {
                                                    setVendorId(v.id);
                                                    setVendorSearchText(v.name);
                                                    setShowVendorDropdown(false);
                                                }}
                                            >
                                                {v.name} {v.phone ? `(${v.phone})` : ''}
                                            </button>
                                        ))}
                                        {vendors.filter(v => v.name.toLowerCase().includes(vendorSearchText.toLowerCase()) || (v.phone && v.phone.includes(vendorSearchText))).length === 0 && (
                                            <div className="px-3 py-2 text-sm text-gray-400">ไม่พบผู้ขาย</div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                        <div>
                            <label className="text-xs text-gray-500 mb-1 block">เลขที่ PO</label>
                            <input
                                type="text" value={poNumber} onChange={e => setPoNumber(e.target.value)}
                                placeholder="PO-xxxx"
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                            />
                        </div>
                        <div>
                            <label className="text-xs text-gray-500 mb-1 block">วันที่รับสินค้า</label>
                            <input
                                type="date" value={receivedDate} onChange={e => setReceivedDate(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                            />
                        </div>
                        <div>
                            <label className="text-xs text-gray-500 mb-1 block">หมายเหตุ</label>
                            <input
                                type="text" value={notes} onChange={e => setNotes(e.target.value)}
                                placeholder="หมายเหตุ (ถ้ามี)"
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                            />
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
                        <div>
                            <p className="text-xs text-gray-400">ชื่อผู้ขาย</p>
                            <p className="text-sm font-medium text-gray-800">{gr.vendor.name}</p>
                        </div>
                        {gr.poNumber && (
                            <div>
                                <p className="text-xs text-gray-400">เลขที่ PO</p>
                                <p className="text-sm font-medium text-blue-700 bg-blue-50 px-2 py-1 rounded-lg inline-block">{gr.poNumber}</p>
                            </div>
                        )}
                        <div>
                            <p className="text-xs text-gray-400">วันที่รับ</p>
                            <p className="text-sm text-gray-800">{formatDate(gr.receivedDate)}</p>
                        </div>
                        {gr.notes && (
                            <div>
                                <p className="text-xs text-gray-400">หมายเหตุ</p>
                                <p className="text-sm text-gray-800">{gr.notes}</p>
                            </div>
                        )}
                    </div>
                )}

                {/* Vendor contact info */}
                {selectedVendor && (selectedVendor.phone || selectedVendor.lineId) && (
                    <div className="mt-3 pt-3 border-t border-gray-100 flex gap-4 flex-wrap">
                        {selectedVendor.phone && (
                            <span className="text-xs text-gray-500">📞 {selectedVendor.phone}</span>
                        )}
                        {selectedVendor.lineId && (
                            <span className="text-xs text-gray-500">💬 LINE: {selectedVendor.lineId}</span>
                        )}
                    </div>
                )}
            </div>

            {/* Items Section */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 mb-4 sm:mb-6 relative z-10">
                <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-gray-100 rounded-t-xl">
                    <h2 className="text-sm font-semibold text-gray-700">รายการสินค้า ({items.length})</h2>
                    {isPending && (
                        <button onClick={addItem} className="text-xs font-medium text-emerald-600 hover:text-emerald-700 flex items-center gap-1">
                            <span className="text-lg leading-none">+</span> เพิ่มรายการ
                        </button>
                    )}
                </div>

                {isPending ? (
                    /* Editable Items */
                    <div>
                        <div className="px-4 sm:px-6 pt-3">
                            <GrBrandBulkLoader
                                products={products}
                                existingProductIds={existingProductIds}
                                zeroQuantityCount={zeroQuantityCount}
                                onLoadBrandProducts={handleLoadBrandProducts}
                                onClearZeroQuantityRows={handleClearZeroQuantityRows}
                            />
                        </div>
                        <div className="divide-y divide-gray-50">
                        {items.map((item, idx) => {
                            const productCostMethod =
                                gr?.items.find(i => i.productId === item.productId)?.product?.costMethod ??
                                products.find(p => p.id === item.productId)?.costMethod;
                            const currentMethod = costMethodOverrides[item.productId] ?? productCostMethod ?? 'MANUAL';
                            const lineCalc = pendingBillTotals.lines[idx];
                            const netUnitCost = computeEffectiveGrItemUnitCost(
                                normalizedPendingItems[idx],
                                pendingBillTotals.discountRatio
                            );
                            const hasAnyDiscountOnLine =
                                lineCalc.itemDiscount > 0 || (pendingBillTotals.discount > 0 && item.unitCost > 0);
                            return (
                            <div key={idx} className="p-4 sm:px-6 space-y-2.5">
                                <div className="flex flex-wrap lg:flex-nowrap gap-3 items-start">
                                    {/* Product */}
                                    <div className="w-full lg:flex-1 lg:min-w-0">
                                        <label className="text-xs text-gray-400 mb-1 block">สินค้า</label>
                                        <GRProductPicker
                                            products={products}
                                            value={item.productId}
                                            onChange={pid => updateItem(idx, 'productId', pid)}
                                        />
                                    </div>
                                    {/* Warehouse */}
                                    <div className="w-[calc(50%-6px)] sm:w-40 lg:w-44 shrink-0">
                                        <label className="text-xs text-gray-400 mb-1 block">คลัง</label>
                                        <select
                                            value={item.warehouseId}
                                            onChange={e => updateItem(idx, 'warehouseId', e.target.value)}
                                            className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
                                        >
                                            {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                                        </select>
                                    </div>
                                    {/* Qty */}
                                    <div className="w-24 lg:w-28 shrink-0">
                                        <label className="text-xs text-gray-400 mb-1 block">จำนวน</label>
                                        <input
                                            type="number" min={0} step="any" value={item.quantity}
                                            onFocus={e => e.target.select()}
                                            onChange={e => updateItem(idx, 'quantity', parseFloat(e.target.value) || 0)}
                                            className={`w-full px-3 py-2 rounded-xl border text-sm text-right tabular-nums focus:ring-2 focus:ring-emerald-500 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                                item.quantity > 0 ? 'border-emerald-300 font-semibold text-emerald-800' : 'border-gray-200 text-gray-500'
                                            }`}
                                        />
                                    </div>
                                    {/* Unit Cost & Item Discount */}
                                    {user?.role === 'ADMIN' && (
                                        <>
                                            <div className="w-32 lg:w-36 shrink-0">
                                                <label className="text-xs text-gray-400 mb-1 block">ต้นทุน/หน่วย</label>
                                                <input
                                                    type="number" min={0} step="0.01" value={item.unitCost}
                                                    onFocus={e => e.target.select()}
                                                    onChange={e => updateItem(idx, 'unitCost', parseFloat(e.target.value) || 0)}
                                                    className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm text-right tabular-nums font-medium focus:ring-2 focus:ring-emerald-500 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                />
                                            </div>
                                            <div className="w-40 lg:w-44 shrink-0">
                                                <label className="text-xs text-amber-600 font-medium mb-1 block">ส่วนลดรวมรายการ</label>
                                                <GrDiscountField
                                                    variant="item"
                                                    mode={item.discountMode}
                                                    value={item.discountInput}
                                                    baseAmount={lineCalc.lineGross}
                                                    onModeChange={m => updateItem(idx, 'discountMode', m)}
                                                    onValueChange={v => updateItem(idx, 'discountInput', v)}
                                                />
                                            </div>
                                        </>
                                    )}
                                    {/* Cost Method */}
                                    {user?.role === 'ADMIN' && (
                                        <div className="w-32 lg:w-36 shrink-0">
                                            <label className="text-xs text-gray-400 mb-1 block">ประเภทต้นทุน</label>
                                            <select
                                                value={currentMethod}
                                                onChange={e => setCostMethodOverrides(prev => ({ ...prev, [item.productId]: e.target.value }))}
                                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
                                            >
                                                <option value="AVG">📊 เฉลี่ย</option>
                                                <option value="LAST">🕐 ล่าสุด</option>
                                                <option value="MANUAL">✏️ กำหนดเอง</option>
                                            </select>
                                        </div>
                                    )}
                                    {/* Manual cost input */}
                                    {user?.role === 'ADMIN' && currentMethod === 'MANUAL' && (
                                        <div className="w-36 lg:w-40 shrink-0">
                                            <label className="text-xs text-gray-400 mb-1 block">ต้นทุนเอง</label>
                                            <input
                                                type="number" min={0} step="0.01" value={item.unitCost}
                                                onChange={e => updateItem(idx, 'unitCost', parseFloat(e.target.value) || 0)}
                                                onFocus={e => e.target.select()}
                                                className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-sm text-right tabular-nums focus:ring-2 focus:ring-amber-500 outline-none font-medium [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                            />
                                        </div>
                                    )}
                                    {/* Remove */}
                                    <div className="flex items-end gap-2 shrink-0 pt-5">
                                        {items.length > 1 && (
                                            <button onClick={() => removeItem(idx)} className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors" title="ลบรายการ">
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                </svg>
                                            </button>
                                        )}
                                    </div>
                                </div>
                                {/* Row 2: Lot No., MFG Date, EXP Date, Total */}
                                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-gray-100 text-xs">
                                    <div className="flex items-center gap-1.5 w-44">
                                        <span className="shrink-0 text-gray-400 font-medium">Lot:</span>
                                        <input
                                            type="text" value={item.lotNo}
                                            onChange={e => updateItem(idx, 'lotNo', e.target.value)}
                                            placeholder="ถ้ามี"
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
                                        />
                                    </div>
                                    <div className="flex items-center gap-1.5 w-48">
                                        <span className="shrink-0 text-gray-500 font-medium">📅 วันผลิต:</span>
                                        <input
                                            type="date" value={item.mfgDate || ''}
                                            onChange={e => updateItem(idx, 'mfgDate', e.target.value)}
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs focus:ring-2 focus:ring-emerald-500 outline-none bg-white text-gray-700"
                                        />
                                    </div>
                                    <div className="flex items-center gap-1.5 w-48">
                                        <span className="shrink-0 text-gray-500 font-medium">⏳ วันหมดอายุ:</span>
                                        <input
                                            type="date" value={item.expDate || ''}
                                            onChange={e => updateItem(idx, 'expDate', e.target.value)}
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs focus:ring-2 focus:ring-emerald-500 outline-none bg-white text-gray-700"
                                        />
                                    </div>
                                    {user?.role === 'ADMIN' && (
                                        <div className="ml-auto text-right">
                                            {lineCalc.itemDiscount > 0 && (
                                                <span className="text-xs text-gray-400 line-through mr-1.5 tabular-nums">
                                                    {formatCurrency(lineCalc.lineGross)}
                                                </span>
                                            )}
                                            <span className="text-xs text-gray-400">รวม: </span>
                                            <span className="text-sm font-semibold text-gray-700 tabular-nums">
                                                {formatCurrency(lineCalc.lineAfterItemDiscount)}
                                            </span>
                                            {hasAnyDiscountOnLine && item.quantity > 0 && (
                                                <span className="ml-2 text-[11px] text-emerald-600 font-medium tabular-nums">
                                                    (ทุนสุทธิ {formatCurrency(netUnitCost)}/หน่วย)
                                                </span>
                                            )}
                                            {(() => {
                                                if (!item.productId || item.quantity <= 0) return null;
                                                const siblings = normalizedPendingItems.filter(
                                                    it => it.productId === item.productId && it.quantity > 0
                                                );
                                                if (siblings.length <= 1) return null;
                                                const totQty = siblings.reduce((s, it) => s + it.quantity, 0);
                                                if (totQty <= 0) return null;
                                                const totVal = siblings.reduce(
                                                    (s, it) => s + it.quantity * computeEffectiveGrItemUnitCost(it, pendingBillTotals.discountRatio),
                                                    0
                                                );
                                                const blended = Math.round((totVal / totQty) * 100) / 100;
                                                return (
                                                    <span className="ml-2 text-[11px] text-teal-700 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded font-medium tabular-nums">
                                                        เฉลี่ยรวมในบิล ({roundQty(totQty)} {item.productUnit || 'หน่วย'}): {formatCurrency(blended)}/หน่วย
                                                    </span>
                                                );
                                            })()}
                                        </div>
                                    )}
                                </div>
                            </div>
                            );
                        })}
                        </div>
                    </div>
                ) : (() => {
                    /* Read-only Items Table */
                    const readOnlyTotals = computeGrBillTotals(gr.items, gr.discount, gr.discountPercent, gr.vatRate);
                    const hasAnyItemDiscount = readOnlyTotals.itemDiscountTotal > 0;
                    return (
                    <>
                        {/* Desktop */}
                        <table className="hidden sm:table w-full">
                            <thead>
                                <tr className="bg-gray-50 border-b border-gray-100">
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">สินค้า</th>
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">คลัง</th>
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Lot No.</th>
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">วันผลิต</th>
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">วันหมดอายุ</th>
                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">จำนวน</th>
                                    {user?.role === 'ADMIN' && <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">ต้นทุน/หน่วย</th>}
                                    {user?.role === 'ADMIN' && hasAnyItemDiscount && <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">ส่วนลดรายการ</th>}
                                    {user?.role === 'ADMIN' && <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">รวม</th>}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {gr.items.map((item, idx) => {
                                    const lineCalc = readOnlyTotals.lines[idx];
                                    const netUnit = computeEffectiveGrItemUnitCost(item, readOnlyTotals.discountRatio);
                                    const showNetUnit = Math.round(netUnit * 100) < Math.round(Number(item.unitCost) * 100);
                                    return (
                                    <tr key={item.id}>
                                        <td className="px-4 py-3">
                                            <p className="text-sm font-medium text-gray-800">{item.product.name}</p>
                                            <p className="text-xs text-gray-400">{item.product.code}</p>
                                        </td>
                                        <td className="px-4 py-3 text-sm text-gray-600">{item.warehouse.name}</td>
                                        <td className="px-4 py-3 text-sm text-gray-600">{item.lotNo || '-'}</td>
                                        <td className="px-4 py-3 text-sm text-gray-600">{item.mfgDate ? formatDate(item.mfgDate) : '-'}</td>
                                        <td className="px-4 py-3 text-sm text-gray-600">
                                            {item.expDate ? (
                                                <span className={new Date(item.expDate) < new Date() ? 'text-red-600 font-semibold' : ''}>
                                                    {formatDate(item.expDate)}
                                                </span>
                                            ) : '-'}
                                        </td>
                                        <td className="px-4 py-3 text-sm text-gray-800 text-right">{item.quantity} {item.product.unit}</td>
                                        {user?.role === 'ADMIN' && (
                                            <td className="px-4 py-3 text-sm text-gray-800 text-right tabular-nums">
                                                <div>{formatCurrency(Number(item.unitCost))}</div>
                                                {showNetUnit && (
                                                    <div className="text-[11px] text-emerald-600 font-medium">
                                                        ทุนสุทธิ {formatCurrency(netUnit)}
                                                    </div>
                                                )}
                                            </td>
                                        )}
                                        {user?.role === 'ADMIN' && hasAnyItemDiscount && (
                                            <td className="px-4 py-3 text-sm text-right tabular-nums">
                                                {lineCalc.itemDiscount > 0 ? (
                                                    <div className="text-amber-600 font-medium">
                                                        <div>-{formatCurrency(lineCalc.itemDiscount)}</div>
                                                        {lineCalc.itemDiscountPercent && (
                                                            <div className="text-[11px] text-amber-500">({lineCalc.itemDiscountPercent}%)</div>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-gray-300">-</span>
                                                )}
                                            </td>
                                        )}
                                        {user?.role === 'ADMIN' && (
                                            <td className="px-4 py-3 text-sm font-semibold text-gray-800 text-right tabular-nums">
                                                {formatCurrency(lineCalc.lineAfterItemDiscount)}
                                            </td>
                                        )}
                                    </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        {/* Mobile */}
                        <div className="sm:hidden divide-y divide-gray-50">
                            {gr.items.map((item, idx) => {
                                const lineCalc = readOnlyTotals.lines[idx];
                                const netUnit = computeEffectiveGrItemUnitCost(item, readOnlyTotals.discountRatio);
                                const showNetUnit = Math.round(netUnit * 100) < Math.round(Number(item.unitCost) * 100);
                                return (
                                <div key={item.id} className="p-4 space-y-1">
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <p className="text-sm font-medium text-gray-800">{item.product.name}</p>
                                            <p className="text-xs text-gray-400">
                                                {item.product.code} · {item.warehouse.name}
                                                {item.lotNo ? ` · Lot: ${item.lotNo}` : ''}
                                                {item.mfgDate ? ` · ผลิต: ${formatDate(item.mfgDate)}` : ''}
                                                {item.expDate ? ` · หมดอายุ: ${formatDate(item.expDate)}` : ''}
                                            </p>
                                        </div>
                                        {user?.role === 'ADMIN' && (
                                            <div className="text-right tabular-nums">
                                                <p className="text-sm font-bold text-gray-800">{formatCurrency(lineCalc.lineAfterItemDiscount)}</p>
                                                {lineCalc.itemDiscount > 0 && (
                                                    <p className="text-[11px] text-amber-600">
                                                        ลด -{formatCurrency(lineCalc.itemDiscount)}
                                                        {lineCalc.itemDiscountPercent ? ` (${lineCalc.itemDiscountPercent}%)` : ''}
                                                    </p>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex justify-between text-xs text-gray-500">
                                        <span>{item.quantity} {item.product.unit}</span>
                                        {user?.role === 'ADMIN' && (
                                            <span className="tabular-nums">
                                                @ {formatCurrency(Number(item.unitCost))}
                                                {showNetUnit && (
                                                    <span className="text-emerald-600 font-medium ml-1.5">
                                                        (สุทธิ {formatCurrency(netUnit)})
                                                    </span>
                                                )}
                                            </span>
                                        )}
                                    </div>
                                </div>
                                );
                            })}
                        </div>
                    </>
                    );
                })()}

                {/* Total & Bill Discount */}
                {user?.role === 'ADMIN' && (
                    <div className="bg-gray-50 border-t border-gray-200 px-4 sm:px-6 py-4 flex justify-end rounded-b-xl">
                        {isPending ? (
                            <GrBillSummaryCard
                                editable
                                totals={pendingBillTotals}
                                billDiscountMode={billDiscountMode}
                                billDiscountValue={billDiscount}
                                onBillDiscountModeChange={setBillDiscountMode}
                                onBillDiscountValueChange={setBillDiscount}
                                vatRate={vatRate}
                                onVatRateChange={setVatRate}
                            />
                        ) : (
                            <GrBillSummaryCard
                                totals={computeGrBillTotals(gr.items, gr.discount, gr.discountPercent, gr.vatRate)}
                                isCancelled={isCancelled}
                            />
                        )}
                    </div>
                )}
            </div>

            {/* Payment Tracking */}
            {user?.role === 'ADMIN' && !isCancelled && (
                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-4 sm:mb-6">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-semibold text-gray-700">💰 สถานะการจ่ายเงิน</h2>
                        <button
                            onClick={async () => {
                                setPaymentSaving(true);
                                try {
                                    await updateGoodsReceivePayment(id, {
                                        goodsPaid,
                                        shippingPaid,
                                        shippingCost: parseFloat(shippingCost) || 0,
                                        unloadingPaid,
                                        unloadingCost: parseFloat(unloadingCost) || 0,
                                    });
                                    showAlert('บันทึกสถานะการจ่ายเงินเรียบร้อย', 'success', 'สำเร็จ');
                                } catch (error) {
                                    showAlert((error as Error).message || 'ไม่สามารถบันทึกได้', 'error', 'เกิดข้อผิดพลาด');
                                }
                                setPaymentSaving(false);
                            }}
                            disabled={paymentSaving}
                            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-medium transition-colors disabled:opacity-50"
                        >
                            {paymentSaving ? 'กำลังบันทึก...' : '💾 บันทึก'}
                        </button>
                    </div>
                    <div className="space-y-4">
                        {/* ค่าสินค้า */}
                        <label className="flex items-center gap-3 cursor-pointer group">
                            <input
                                type="checkbox"
                                checked={goodsPaid}
                                onChange={(e) => setGoodsPaid(e.target.checked)}
                                className="w-5 h-5 rounded border-gray-300 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
                            />
                            <div className="flex-1">
                                <span className="text-sm font-medium text-gray-700 group-hover:text-emerald-600 transition-colors">จ่ายค่าสินค้าแล้ว</span>
                                <p className="text-xs text-gray-400">มูลค่า {formatCurrency(isPending ? total : Number(gr.totalAmount))}</p>
                            </div>
                            {goodsPaid && <span className="text-xs font-medium text-emerald-600 bg-emerald-50 px-2 py-1 rounded-full">✓ จ่ายแล้ว</span>}
                        </label>

                        {/* ค่ารถบรรทุก */}
                        <div className="border-t border-gray-100 pt-4">
                            <label className="flex items-center gap-3 cursor-pointer group">
                                <input
                                    type="checkbox"
                                    checked={shippingPaid}
                                    onChange={(e) => setShippingPaid(e.target.checked)}
                                    className="w-5 h-5 rounded border-gray-300 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
                                />
                                <span className="text-sm font-medium text-gray-700 group-hover:text-emerald-600 transition-colors">จ่ายค่ารถบรรทุกสินค้าแล้ว</span>
                                {shippingPaid && <span className="text-xs font-medium text-emerald-600 bg-emerald-50 px-2 py-1 rounded-full">✓ จ่ายแล้ว</span>}
                            </label>
                            <div className="mt-3 ml-8">
                                <label className="text-xs text-gray-500 mb-1 block">ยอดค่ารถบรรทุก (บาท)</label>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={shippingCost}
                                    onChange={(e) => setShippingCost(e.target.value)}
                                    onFocus={(e) => e.target.select()}
                                    className="w-48 px-3 py-2 rounded-xl border border-gray-200 text-sm text-right focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                                    placeholder="0.00"
                                />
                            </div>
                        </div>

                        {/* ค่าลงสินค้า */}
                        <div className="border-t border-gray-100 pt-4">
                            <label className="flex items-center gap-3 cursor-pointer group">
                                <input
                                    type="checkbox"
                                    checked={unloadingPaid}
                                    onChange={(e) => setUnloadingPaid(e.target.checked)}
                                    className="w-5 h-5 rounded border-gray-300 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
                                />
                                <span className="text-sm font-medium text-gray-700 group-hover:text-emerald-600 transition-colors">จ่ายค่าลงสินค้าแล้ว</span>
                                {unloadingPaid && <span className="text-xs font-medium text-emerald-600 bg-emerald-50 px-2 py-1 rounded-full">✓ จ่ายแล้ว</span>}
                            </label>
                            <div className="mt-3 ml-8">
                                <label className="text-xs text-gray-500 mb-1 block">ยอดค่าลงสินค้า (บาท)</label>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={unloadingCost}
                                    onChange={(e) => setUnloadingCost(e.target.value)}
                                    onFocus={(e) => e.target.select()}
                                    className="w-48 px-3 py-2 rounded-xl border border-gray-200 text-sm text-right focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                                    placeholder="0.00"
                                />
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Actions */}
            {isPending && (
                <div className="space-y-3">
                    {/* Save button */}
                    <button
                        onClick={handleSave}
                        disabled={saving}
                        className="w-full py-2.5 rounded-xl bg-blue-500 hover:bg-blue-600 text-white font-medium text-sm shadow-md shadow-blue-200 disabled:opacity-50 transition-colors"
                    >
                        {saving ? '💾 กำลังบันทึก...' : '💾 บันทึกการแก้ไข'}
                    </button>

                    {/* Approve / Reject buttons */}
                    {user?.role === 'ADMIN' && (
                        <div className="flex gap-3">
                            <button
                                onClick={() => setShowReject(true)}
                                disabled={actionLoading !== ''}
                                className="flex-1 py-2.5 rounded-xl border-2 border-red-200 text-red-600 font-medium text-sm hover:bg-red-50 disabled:opacity-50"
                            >
                                {actionLoading === 'reject' ? 'กำลังดำเนินการ...' : '❌ ปฏิเสธ'}
                            </button>
                            <button
                                onClick={() => setShowApprove(true)}
                                disabled={actionLoading !== ''}
                                className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-medium text-sm hover:from-emerald-600 hover:to-teal-600 shadow-md shadow-emerald-200 disabled:opacity-50"
                            >
                                {actionLoading === 'approve' ? 'กำลังดำเนินการ...' : '✅ อนุมัติรับสินค้า'}
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* Delete button - only visible if pending or rejected (never approved or cancelled) */}
            {gr.status !== 'APPROVED' && gr.status !== 'CANCELLED' && (
            <div className="mt-4">
                <button
                    onClick={() => setShowDelete(true)}
                    disabled={actionLoading !== ''}
                    className="w-full py-2.5 rounded-xl border border-gray-200 text-gray-500 font-medium text-sm hover:bg-gray-50 hover:text-red-500 hover:border-red-200 disabled:opacity-50 transition-colors"
                >
                    {actionLoading === 'delete' ? 'กำลังลบ...' : '🗑️ ลบรายการ'}
                </button>
            </div>
            )}

            {/* Cancel Approved GR Modal */}
            {showCancelModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-fade-in">
                        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between bg-red-50/60">
                            <div>
                                <h3 className="text-base font-bold text-red-700">❌ ยกเลิกใบรับสินค้า {gr.grNumber}</h3>
                                <p className="text-xs text-red-600 mt-0.5">ระบบจะหักสต็อกออกเท่ากับจำนวนที่รับเข้าในใบนี้ และบันทึก Log การยกเลิก</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => !actionLoading && setShowCancelModal(false)}
                                className="text-gray-400 hover:text-gray-600 text-xl leading-none px-2"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-5 overflow-y-auto space-y-4">
                            {hasNegativeAfterCancel && (
                                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
                                    <p className="font-bold text-amber-900">⚠️ มีรายการที่สต็อกคงเหลือน้อยกว่ายอดที่จะยกเลิก</p>
                                    <p>
                                        เนื่องจากสินค้าบางส่วนถูกขายหรือตัดออกไปแล้ว ระบบจะหักสต็อกออกเต็มจำนวนที่รับเข้า ทำให้สต็อกกลายเป็นค่าติดลบชั่วคราว (หน้าร้าน POS ยังขายต่อได้ตามปกติ และเมื่อคีย์ใบรับสินค้าใหม่ที่ถูกต้อง สต็อกจะกลับมาตรงตามจริงอัตโนมัติ)
                                    </p>
                                </div>
                            )}

                            <div>
                                <p className="text-xs font-semibold text-gray-600 mb-2">สรุปสต็อกที่จะถูกหักคืน ({cancelStockPreview.length} รายการคลัง)</p>
                                <div className="border border-gray-200 rounded-xl overflow-hidden">
                                    <table className="w-full text-xs">
                                        <thead>
                                            <tr className="bg-gray-50 border-b border-gray-200 text-gray-500">
                                                <th className="px-3 py-2 text-left font-semibold">สินค้า</th>
                                                <th className="px-3 py-2 text-left font-semibold">คลัง</th>
                                                <th className="px-3 py-2 text-right font-semibold">คงเหลือปัจจุบัน</th>
                                                <th className="px-3 py-2 text-right font-semibold">หักคืน</th>
                                                <th className="px-3 py-2 text-right font-semibold">หลังยกเลิก</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100">
                                            {cancelStockPreview.map(row => (
                                                <tr key={row.key} className={row.afterQty < 0 ? 'bg-amber-50/40' : ''}>
                                                    <td className="px-3 py-2">
                                                        <p className="font-medium text-gray-800">{row.productName}</p>
                                                        <p className="text-[11px] text-gray-400 font-mono">{row.productCode}</p>
                                                    </td>
                                                    <td className="px-3 py-2 text-gray-600">{row.warehouseName}</td>
                                                    <td className="px-3 py-2 text-right tabular-nums text-gray-700">{row.currentQty.toLocaleString()} {row.unit}</td>
                                                    <td className="px-3 py-2 text-right tabular-nums font-semibold text-red-600">-{row.deductQty.toLocaleString()} {row.unit}</td>
                                                    <td className="px-3 py-2 text-right tabular-nums font-bold">
                                                        <span className={row.afterQty < 0 ? 'text-red-600 bg-red-100 px-1.5 py-0.5 rounded' : 'text-gray-800'}>
                                                            {row.afterQty.toLocaleString()} {row.unit}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                                    เหตุผลการยกเลิก <span className="text-red-500">*</span>
                                </label>
                                <textarea
                                    rows={3}
                                    value={cancelReason}
                                    onChange={e => setCancelReason(e.target.value)}
                                    placeholder="เช่น คีย์จำนวนรับเข้าผิด, เลือกสินค้าผิดตัว, คีย์เอกสารซ้ำ..."
                                    className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-red-400 focus:border-transparent outline-none resize-none"
                                    autoFocus
                                />
                            </div>
                        </div>

                        <div className="px-5 py-3.5 border-t border-gray-100 bg-gray-50 flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={() => setShowCancelModal(false)}
                                disabled={actionLoading === 'cancel'}
                                className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-gray-600 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
                            >
                                ปิด
                            </button>
                            <button
                                type="button"
                                onClick={handleCancelApproved}
                                disabled={actionLoading === 'cancel' || !cancelReason.trim()}
                                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold shadow-sm disabled:opacity-50 transition-colors"
                            >
                                {actionLoading === 'cancel' ? '⏳ กำลังยกเลิกและคืนสต็อก...' : 'ยืนยันยกเลิกและหักสต็อกคืน'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modals */}
            <ConfirmModal
                isOpen={showApprove}
                onClose={() => setShowApprove(false)}
                onConfirm={handleApprove}
                title="ยืนยันรับสินค้าเข้าคลัง"
                message="สินค้าจะถูกเพิ่มเข้า Stock ทันที ยืนยันดำเนินการ?"
                confirmText="อนุมัติ"
                variant="success"
                loading={actionLoading === 'approve'}
            />
            <ConfirmModal
                isOpen={showReject}
                onClose={() => setShowReject(false)}
                onConfirm={handleReject}
                title="ยืนยันปฏิเสธการรับสินค้า"
                message="ยืนยันปฏิเสธรายการรับสินค้านี้?"
                confirmText="ปฏิเสธ"
                variant="danger"
                loading={actionLoading === 'reject'}
            />
            <ConfirmModal
                isOpen={showDelete}
                onClose={() => setShowDelete(false)}
                onConfirm={handleDelete}
                title="ยืนยันลบรายการรับสินค้า"
                message={`ต้องการลบ ${gr.grNumber} ใช่หรือไม่? การดำเนินการนี้ไม่สามารถย้อนกลับได้`}
                confirmText="ลบ"
                variant="danger"
                loading={actionLoading === 'delete'}
            />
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
