'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { updateProductCost } from '@/app/actions/products';
import { computeEffectiveGrItemUnitCost } from '@/lib/gr-discount-math';
import { formatCurrency, formatDate, formatDateTime, roundQty } from '@/lib/utils';
import AlertModal from '@/components/AlertModal';
import { useUser } from '@/hooks/useUser';

interface ProductStock {
    id: string;
    productId: string;
    warehouseId: string;
    quantity: number;
    avgCost: number | string;
    lastCost: number | string;
    warehouse: { id: string; name: string };
}

interface StockTransaction {
    id: string;
    type: string;
    quantity: number;
    warehouseId: string;
    unitCost: number | string;
    actualCost?: number;
    sellingPrice?: number;
    reference: string | null;
    lotNo: string | null;
    notes: string | null;
    createdAt: string;
    warehouse: { name: string };
    user: { name: string } | null;
}

interface ProductPrice {
    id: string;
    price: number | string;
    customerGroupId: string;
    customerGroup: { name: string };
    productUnitId: string | null;
    productUnit: { id: string; unitName: string } | null;
}

interface ProductUnit {
    id: string;
    unitName: string;
    conversionRate: number | string;
    sellingPrice: number | string;
    isBaseUnit: boolean;
}

interface ProductPriceTier {
    id: string;
    productId: string;
    productUnitId: string | null;
    productUnit?: { id: string; unitName: string } | null;
    minQuantity: number;
    price: number | string;
}

interface ProductGoodsReceiveItem {
    id: string;
    goodsReceiveId: string;
    quantity: number;
    unitCost: number | string;
    itemDiscount?: number | string;
    itemDiscountPercent?: number | string | null;
    totalCost: number | string;
    lotNo: string | null;
    mfgDate: string | null;
    expDate: string | null;
    goodsReceive: {
        id: string;
        grNumber: string;
        receivedDate: string;
        status: string;
        discount?: number | string;
        discountPercent?: number | string | null;
        vatRate?: number | string;
        vatAmount?: number | string;
        totalAmount?: number | string;
        notes: string | null;
        cancelReason?: string | null;
        cancelledAt?: string | null;
        vendor: { id: string; name: string };
        createdBy: { name: string };
        cancelledBy?: { name: string } | null;
    };
    warehouse: { id: string; name: string };
}

interface ProductLog {
    id: string;
    action: string;
    field: string | null;
    oldValue: string | null;
    newValue: string | null;
    details: string | null;
    createdAt: string;
    user: { name: string } | null;
}

interface ProductDetail {
    id: string;
    code: string;
    barcode: string | null;
    name: string;
    description: string | null;
    posNote?: string | null;
    unit: string;
    cost: number | string;
    costMethod: string;
    price: number | string;
    brand: string | null;
    packaging: string | null;
    imageUrl: string | null;
    productGroupId: string | null;
    productGroup: { name: string } | null;
    pointsPerUnit: number;
    minStock: number;
    isActive: boolean;
    mfgDate: string | null;
    expDate: string | null;
    createdAt: string;
    productStocks: ProductStock[];
    productPrices: ProductPrice[];
    productUnits: ProductUnit[];
    priceTiers?: ProductPriceTier[];
    goodsReceiveItems?: ProductGoodsReceiveItem[];
    stockTransactions: StockTransaction[];
    productLogs: ProductLog[];
    txSumAfterFilter?: number;
    txSumAfterFilterPerWarehouse?: Record<string, number>;
    computedAvgCost?: number;
    computedLastCost?: number;
}

const txTypeLabels: Record<string, { label: string; color: string; icon: string }> = {
    GOODS_RECEIVE: { label: 'รับสินค้า', color: 'text-emerald-700 bg-emerald-50', icon: '📥' },
    GOODS_RECEIVE_CANCEL: { label: 'ยกเลิกรับเข้า', color: 'text-rose-700 bg-rose-50', icon: '❌' },
    SALE: { label: 'ขาย', color: 'text-blue-700 bg-blue-50', icon: '💰' },
    SALE_CANCEL: { label: 'ยกเลิกบิล', color: 'text-rose-700 bg-rose-50', icon: '❌' },
    SALE_RETURN: { label: 'คืนสินค้า', color: 'text-orange-700 bg-orange-50', icon: '📦' },
    TRANSFER_IN: { label: 'โอนเข้า', color: 'text-purple-700 bg-purple-50', icon: '⬅️' },
    TRANSFER_OUT: { label: 'โอนออก', color: 'text-orange-700 bg-orange-50', icon: '➡️' },
    TRANSFER_CANCEL: { label: 'ยกเลิกโอน', color: 'text-rose-700 bg-rose-50', icon: '❌' },
    ADJUSTMENT: { label: 'ปรับ', color: 'text-gray-700 bg-gray-50', icon: '🔧' },
    FACTORY_RETURN: { label: 'เคลมคืน', color: 'text-red-700 bg-red-50', icon: '🔙' },
    WITHDRAWAL: { label: 'เบิกจ่าย', color: 'text-violet-700 bg-violet-50', icon: '📤' },
    BRANCH_TRANSFER_OUT: { label: 'โอนไปสาขาอื่น', color: 'text-indigo-700 bg-indigo-50', icon: '🏢' },
    BRANCH_TRANSFER_IN: { label: 'รับโอนต่างสาขา', color: 'text-teal-700 bg-teal-50', icon: '📥' },
    BRANCH_TRANSFER_CANCEL: { label: 'ยกเลิกโอนสาขา', color: 'text-rose-700 bg-rose-50', icon: '↩️' },
};

export default function ProductDetailPage() {
    const params = useParams();
    const router = useRouter();
    const id = params.id as string;
    const user = useUser();

    const [product, setProduct] = useState<ProductDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<'stock' | 'gr' | 'log' | 'editLog'>('stock');

    // Transaction date filter (default 7 days back)
    const getDefaultFrom = () => {
        const d = new Date();
        d.setDate(d.getDate() - 7);
        return d.toISOString().slice(0, 10);
    };
    const getDefaultTo = () => new Date().toISOString().slice(0, 10);
    const [txDateFrom, setTxDateFrom] = useState(getDefaultFrom);
    const [txDateTo, setTxDateTo] = useState(getDefaultTo);
    const [txLoading, setTxLoading] = useState(false);

    // Cost editing (product-level)
    const [costType, setCostType] = useState<'avg' | 'last' | 'custom'>('avg');
    const [customCost, setCustomCost] = useState('0');
    const [savingCost, setSavingCost] = useState(false);

    // Points editing
    const [pointsValue, setPointsValue] = useState('0');

    // Price editing
    const [sellingPriceValue, setSellingPriceValue] = useState('0');

    // Unit editing
    const [unitValue, setUnitValue] = useState('');

    // Product info editing
    const [infoForm, setInfoForm] = useState({ code: '', barcode: '', name: '', description: '', posNote: '', brand: '', packaging: '', productGroupId: '', minStock: 10, mfgDate: '', expDate: '' });
    const [savingInfo, setSavingInfo] = useState(false);
    const [dupBarcodeProduct, setDupBarcodeProduct] = useState<{ id: string; code: string; name: string } | null>(null);
    const [productGroups, setProductGroups] = useState<{ id: string; name: string }[]>([]);
    const [brands, setBrands] = useState<string[]>([]);
    const [packagings, setPackagings] = useState<string[]>([]);
    const [unitNames, setUnitNames] = useState<string[]>([]);

    // Image upload
    const [uploading, setUploading] = useState(false);

    // Inline editing
    const [savingId, setSavingId] = useState<string | null>(null);
    const [customerGroups, setCustomerGroups] = useState<{ id: string; name: string }[]>([]);
    // Temp rows for adding new items (not yet saved)
    const [newPriceRows, setNewPriceRows] = useState<{ customerGroupId: string; productUnitId: string; price: number }[]>([]);
    const [newUnitRows, setNewUnitRows] = useState<{ unitName: string; conversionRate: number; sellingPrice: number; isBaseUnit: boolean }[]>([]);
    const [newTierRows, setNewTierRows] = useState<{ productUnitId: string; minQuantity: number; price: number }[]>([]);

    // Alert modal
    const [alertModal, setAlertModal] = useState<{ open: boolean; message: string; type: 'success' | 'error' | 'warning'; title?: string }>({ open: false, message: '', type: 'error' });
    const showAlert = useCallback((message: string, type: 'success' | 'error' | 'warning' = 'error', title?: string) => {
        setAlertModal({ open: true, message, type, title });
    }, []);

    useEffect(() => {
        const trimmed = infoForm.barcode.trim();
        if (!trimmed || (product?.barcode && trimmed.toLowerCase() === product.barcode.toLowerCase())) {
            setDupBarcodeProduct(null);
            return;
        }
        const timer = setTimeout(() => {
            fetch(`/api/products?checkBarcode=${encodeURIComponent(trimmed)}&excludeId=${encodeURIComponent(id)}`)
                .then(r => r.json())
                .then(data => setDupBarcodeProduct(data?.duplicate || null))
                .catch(() => setDupBarcodeProduct(null));
        }, 300);
        return () => clearTimeout(timer);
    }, [infoForm.barcode, id, product?.barcode]);

    const refetchTransactions = useCallback(async (from?: string, to?: string) => {
        if (!id) return;
        setTxLoading(true);
        try {
            const params = new URLSearchParams();
            if (from) params.set('txFrom', from);
            if (to) params.set('txTo', to);
            const res = await fetch(`/api/products/${id}?${params.toString()}`);
            const data = await res.json();
            if (data.stockTransactions) {
                setProduct(prev => prev ? {
                    ...prev,
                    stockTransactions: data.stockTransactions,
                    txSumAfterFilter: data.txSumAfterFilter ?? undefined,
                } : prev);
            }
        } catch { /* ignore */ }
        setTxLoading(false);
    }, [id]);

    useEffect(() => {
        const params = new URLSearchParams();
        params.set('txFrom', getDefaultFrom());
        params.set('txTo', getDefaultTo());
        fetch(`/api/products/${id}?${params.toString()}`)
            .then(r => r.json())
            .then(data => { setProduct(data); setLoading(false); });
        fetch('/api/customer-groups')
            .then(r => r.json())
            .then(data => setCustomerGroups(data));
        fetch('/api/product-groups')
            .then(r => r.json())
            .then(data => setProductGroups(Array.isArray(data) ? data : []));
        fetch('/api/products/brands')
            .then(r => r.json())
            .then(data => setBrands(Array.isArray(data) ? data : []));
        fetch('/api/products/packagings')
            .then(r => r.json())
            .then(data => setPackagings(Array.isArray(data) ? data : []));
        fetch('/api/products/unit-names')
            .then(r => r.json())
            .then(data => setUnitNames(Array.isArray(data) ? data : []));
    }, [id]);

    // Initialize form values when product loads
    useEffect(() => {
        if (product) {
            setInfoForm({
                code: product.code,
                barcode: product.barcode || '',
                name: product.name,
                description: product.description || '',
                posNote: product.posNote || '',
                brand: product.brand || '',
                packaging: product.packaging || '',
                productGroupId: product.productGroupId || '',
                minStock: product.minStock,
                mfgDate: product.mfgDate ? product.mfgDate.slice(0, 10) : '',
                expDate: product.expDate ? product.expDate.slice(0, 10) : '',
            });
            setDupBarcodeProduct(null);
            setSellingPriceValue(String(Number(product.price)));
            setPointsValue(String(product.pointsPerUnit));
            setUnitValue(product.unit);
            setCustomCost(String(Number(product.cost)));

            // Load cost method from DB
            const method = product.costMethod || 'MANUAL';
            if (method === 'AVG') setCostType('avg');
            else if (method === 'LAST') setCostType('last');
            else setCostType('custom');
        }
    }, [product]);

    // Use server-computed costs from ALL GOODS_RECEIVE StockTransactions
    const globalAvgCost = product?.computedAvgCost ?? 0;
    const globalLastCost = product?.computedLastCost ?? 0;

    const refreshProduct = async () => {
        const data = await fetch(`/api/products/${id}`).then(r => r.json());
        setProduct(data);
    };

    // Image upload handler
    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setUploading(true);
        try {
            const formData = new FormData();
            formData.append('file', file);
            const uploadRes = await fetch('/api/upload', { method: 'POST', body: formData });
            const uploadData = await uploadRes.json();
            if (!uploadRes.ok) throw new Error(uploadData.error || 'อัปโหลดล้มเหลว');

            const res = await fetch(`/api/products/${id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ imageUrl: uploadData.url }),
            });
            if (!res.ok) throw new Error('บันทึกรูปล้มเหลว');
            await refreshProduct();
            showAlert('อัปโหลดรูปสำเร็จ', 'success', 'สำเร็จ');
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setUploading(false);
        }
    };

    // Price inline CRUD
    const handleSaveExistingPrice = async (pp: ProductPrice) => {
        setSavingId(pp.id);
        try {
            const res = await fetch(`/api/products/${id}/prices`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerGroupId: pp.customerGroupId, productUnitId: pp.productUnitId || null, price: Number(pp.price) }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'เกิดข้อผิดพลาด');
            showAlert('บันทึกราคาเรียบร้อย', 'success', 'สำเร็จ');
            await refreshProduct();
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setSavingId(null);
        }
    };

    const handleSaveNewPrice = async (row: { customerGroupId: string; productUnitId: string; price: number }, idx: number) => {
        if (!row.customerGroupId) { showAlert('กรุณาเลือกกลุ่มลูกค้า', 'warning', 'แจ้งเตือน'); return; }
        setSavingId(`new-price-${idx}`);
        try {
            const res = await fetch(`/api/products/${id}/prices`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(row),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'เกิดข้อผิดพลาด');
            showAlert('เพิ่มราคาเรียบร้อย', 'success', 'สำเร็จ');
            setNewPriceRows(prev => prev.filter((_, i) => i !== idx));
            await refreshProduct();
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setSavingId(null);
        }
    };

    const handleDeletePrice = async (pp: ProductPrice) => {
        if (!confirm(`ลบราคากลุ่ม "${pp.customerGroup.name}" ?`)) return;
        try {
            const res = await fetch(`/api/products/${id}/prices?priceId=${pp.id}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'เกิดข้อผิดพลาด');
            showAlert('ลบราคาเรียบร้อย', 'success', 'สำเร็จ');
            await refreshProduct();
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        }
    };

    // Unit inline CRUD
    const handleSaveExistingUnit = async (unit: ProductUnit) => {
        setSavingId(unit.id);
        try {
            const res = await fetch(`/api/products/${id}/units/${unit.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ unitName: unit.unitName, conversionRate: Number(unit.conversionRate), sellingPrice: Number(unit.sellingPrice), isBaseUnit: unit.isBaseUnit }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'เกิดข้อผิดพลาด');
            showAlert('บันทึกหน่วยเรียบร้อย', 'success', 'สำเร็จ');
            await refreshProduct();
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setSavingId(null);
        }
    };

    const handleSaveNewUnit = async (row: { unitName: string; conversionRate: number; sellingPrice: number; isBaseUnit: boolean }, idx: number) => {
        if (!row.unitName.trim()) { showAlert('กรุณากรอกชื่อหน่วย', 'warning', 'แจ้งเตือน'); return; }
        setSavingId(`new-unit-${idx}`);
        try {
            const res = await fetch(`/api/products/${id}/units`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(row),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'เกิดข้อผิดพลาด');
            showAlert('เพิ่มหน่วยขายเรียบร้อย', 'success', 'สำเร็จ');
            setNewUnitRows(prev => prev.filter((_, i) => i !== idx));
            await refreshProduct();
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setSavingId(null);
        }
    };

    const handleDeleteUnit = async (unit: ProductUnit) => {
        if (!confirm(`ลบหน่วย "${unit.unitName}" ?`)) return;
        try {
            const res = await fetch(`/api/products/${id}/units/${unit.id}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'เกิดข้อผิดพลาด');
            showAlert('ลบหน่วยขายเรียบร้อย', 'success', 'สำเร็จ');
            await refreshProduct();
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        }
    };

    const updateExistingPrice = (ppId: string, field: string, value: any) => {
        if (!product) return;
        setProduct({ ...product, productPrices: product.productPrices.map(pp => pp.id === ppId ? { ...pp, [field]: value } : pp) });
    };

    const updateExistingUnit = (unitId: string, updates: Partial<ProductUnit>) => {
        if (!product) return;
        setProduct({ ...product, productUnits: product.productUnits.map(u => u.id === unitId ? { ...u, ...updates } : u) });
    };

    // Price Tiers CRUD
    const handleSaveExistingTier = async (tier: ProductPriceTier) => {
        setSavingId(tier.id);
        try {
            const res = await fetch(`/api/products/${id}/tiers`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tierId: tier.id,
                    productUnitId: tier.productUnitId || null,
                    minQuantity: Number(tier.minQuantity),
                    price: Number(tier.price),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'เกิดข้อผิดพลาด');
            showAlert('บันทึกขั้นราคาเรียบร้อย', 'success', 'สำเร็จ');
            await refreshProduct();
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setSavingId(null);
        }
    };

    const handleSaveNewTier = async (row: { productUnitId: string; minQuantity: number; price: number }, idx: number) => {
        if (!row.minQuantity || row.minQuantity < 1) { showAlert('กรุณากรอกจำนวนขั้นต่ำตั้งแต่ 1 ขึ้นไป', 'warning', 'แจ้งเตือน'); return; }
        if (row.price === undefined || row.price < 0) { showAlert('กรุณากรอกราคาให้ถูกต้อง', 'warning', 'แจ้งเตือน'); return; }
        setSavingId(`new-tier-${idx}`);
        try {
            const res = await fetch(`/api/products/${id}/tiers`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(row),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'เกิดข้อผิดพลาด');
            showAlert('เพิ่มขั้นราคาเรียบร้อย', 'success', 'สำเร็จ');
            setNewTierRows(prev => prev.filter((_, i) => i !== idx));
            await refreshProduct();
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setSavingId(null);
        }
    };

    const handleDeleteTier = async (tier: ProductPriceTier) => {
        const unitName = tier.productUnit?.unitName || product?.unit || 'หน่วยหลัก';
        if (!confirm(`ลบขั้นราคา "${unitName} (ซื้อตั้งแต่ ${tier.minQuantity} ขึ้นไป)" ?`)) return;
        try {
            const res = await fetch(`/api/products/${id}/tiers?tierId=${tier.id}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'เกิดข้อผิดพลาด');
            showAlert('ลบขั้นราคาเรียบร้อย', 'success', 'สำเร็จ');
            await refreshProduct();
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        }
    };

    const updateExistingTier = (tierId: string, updates: Partial<ProductPriceTier>) => {
        if (!product) return;
        setProduct({
            ...product,
            priceTiers: (product.priceTiers || []).map(t => t.id === tierId ? { ...t, ...updates } : t)
        });
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }

    if (!product) return null;

    const totalStock = product.productStocks.reduce((s, ps) => s + ps.quantity, 0);
    const isLowStock = totalStock < product.minStock;

    return (
        <div className="animate-fade-in max-w-[1600px] w-full mx-auto">
            {/* Back + Header */}
            <button onClick={() => router.push('/products')} className="text-sm text-gray-500 hover:text-gray-700 mb-3 flex items-center gap-1">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                กลับรายการสินค้า
            </button>

            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-xl font-bold text-gray-800">📦 {product.name}</h1>
                    {product.expDate && (
                        <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${
                            new Date(product.expDate) < new Date()
                                ? 'bg-red-100 text-red-700'
                                : new Date(product.expDate).getTime() - Date.now() < 30 * 24 * 3600 * 1000
                                    ? 'bg-amber-100 text-amber-700'
                                    : 'bg-emerald-100 text-emerald-700'
                        }`}>
                            {new Date(product.expDate) < new Date() ? '⚠️ หมดอายุแล้ว: ' : '⏳ หมดอายุ: '}
                            {formatDate(product.expDate)}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <Link
                        href={`/products/barcodes?productId=${product.id}`}
                        className="shrink-0 px-3.5 py-2 rounded-xl text-sm font-medium border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 transition-colors shadow-xs"
                    >
                        🏷️ พิมพ์บาร์โค้ด
                    </Link>
                    <button
                        onClick={async () => {
                            try {
                                const res = await fetch(`/api/products/${id}`, {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ isActive: !product.isActive }),
                                });
                                if (!res.ok) throw new Error('เกิดข้อผิดพลาด');
                                await refreshProduct();
                                showAlert(product.isActive ? 'ปิดใช้งานสินค้าแล้ว' : 'เปิดใช้งานสินค้าแล้ว', 'success', 'สำเร็จ');
                            } catch (error) {
                                showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
                            }
                        }}
                        className={`shrink-0 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${product.isActive
                            ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                            : 'bg-red-100 text-red-700 hover:bg-red-200'
                            }`}
                    >
                        {product.isActive ? '✅ เปิดใช้งาน' : '🚫 ปิดใช้งาน'}
                    </button>
                </div>
            </div>

            {/* Product Image */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-6">
                <h2 className="font-bold text-gray-800 mb-3">🖼️ รูปสินค้า</h2>
                <div className="flex items-center gap-4">
                    {product.imageUrl ? (
                        <img src={product.imageUrl} alt={product.name} className="w-32 h-32 object-cover rounded-xl border border-gray-200" />
                    ) : (
                        <div className="w-32 h-32 bg-gray-100 rounded-xl border-2 border-dashed border-gray-300 flex items-center justify-center text-gray-400 text-sm">
                            ไม่มีรูป
                        </div>
                    )}
                    <div>
                        <label className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium cursor-pointer transition-colors ${uploading ? 'bg-gray-200 text-gray-500' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'}`}>
                            <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" disabled={uploading} />
                            {uploading ? '⏳ กำลังอัปโหลด...' : (product.imageUrl ? '🔄 เปลี่ยนรูป' : '📷 อัปโหลดรูป')}
                        </label>
                        <p className="text-xs text-gray-400 mt-2">รองรับ JPEG, PNG, WebP (สูงสุด 5MB)</p>
                    </div>
                </div>
            </div>

            {/* Product Info Form Card */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-6">
                <h2 className="font-bold text-gray-800 mb-4">ข้อมูลสินค้า</h2>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">รหัสสินค้า (Code)</label>
                        <input type="text" value={infoForm.code} onChange={e => setInfoForm({ ...infoForm, code: e.target.value })}
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm font-mono" />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">บาร์โค้ด (Barcode)</label>
                        <input type="text" value={infoForm.barcode} onChange={e => setInfoForm({ ...infoForm, barcode: e.target.value })}
                            className={`w-full px-4 py-2.5 rounded-xl border outline-none text-sm font-mono ${
                                dupBarcodeProduct
                                    ? 'border-red-400 bg-red-50/40 focus:ring-2 focus:ring-red-500 focus:border-transparent'
                                    : 'border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent'
                            }`}
                            placeholder="ระบุบาร์โค้ด หรือสแกน" />
                        {dupBarcodeProduct && (
                            <p className="text-xs text-red-600 mt-1 font-medium">
                                ⚠️ บาร์โค้ดซ้ำกับสินค้า &ldquo;{dupBarcodeProduct.name}&rdquo; (รหัส: {dupBarcodeProduct.code})
                            </p>
                        )}
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">ชื่อสินค้า *</label>
                        <input type="text" value={infoForm.name} onChange={e => setInfoForm({ ...infoForm, name: e.target.value })}
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm" />
                    </div>
                </div>

                <div className="mb-4">
                    <label className="block text-sm font-medium text-gray-600 mb-1.5">คำอธิบาย</label>
                    <textarea value={infoForm.description} onChange={e => setInfoForm({ ...infoForm, description: e.target.value })}
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm" rows={2} />
                </div>

                <div className="mb-4 p-3.5 rounded-xl bg-amber-50/50 border border-amber-200">
                    <label className="block text-sm font-semibold text-amber-900 mb-1">
                        📌 หมายเหตุสินค้า / โปรโมชั่น (แสดงให้พนักงานเห็นหน้า POS)
                    </label>
                    <textarea
                        value={infoForm.posNote}
                        onChange={e => setInfoForm({ ...infoForm, posNote: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-xl border border-amber-200 bg-white focus:ring-2 focus:ring-amber-400 focus:border-transparent outline-none text-sm"
                        rows={2}
                        placeholder="เช่น โปร 5 แถม 1, ซื้อครบ 10 กระสอบแถมเสื้อ 1 ตัว..."
                    />
                </div>

                <div className="grid grid-cols-2 gap-4 mb-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">หมวดหมู่สินค้า</label>
                        <select value={infoForm.productGroupId} onChange={e => setInfoForm({ ...infoForm, productGroupId: e.target.value })}
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm">
                            <option value="">-- ไม่ระบุ --</option>
                            {productGroups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">ยี่ห้อ (Brand)</label>
                        <input type="text" value={infoForm.brand} onChange={e => setInfoForm({ ...infoForm, brand: e.target.value })}
                            list="brand-suggestions"
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                            placeholder="พิมพ์เพื่อค้นหาหรือเพิ่มใหม่" />
                        <datalist id="brand-suggestions">
                            {brands.map(b => <option key={b} value={b} />)}
                        </datalist>
                    </div>
                </div>

                <div className="mb-4">
                    <label className="block text-sm font-medium text-gray-600 mb-1.5">บรรจุภัณฑ์</label>
                    <input type="text" value={infoForm.packaging} onChange={e => setInfoForm({ ...infoForm, packaging: e.target.value })}
                        list="packaging-suggestions"
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm sm:w-1/2"
                        placeholder="เช่น ถุง 50 กก., กระสอบ 25 กก..." />
                    <datalist id="packaging-suggestions">
                        {packagings.map(p => <option key={p} value={p} />)}
                    </datalist>
                </div>

                {/* Cost with 3 options - Admin only */}
                {user?.role === 'ADMIN' && <div className="mb-4">
                    <label className="block text-sm font-medium text-gray-600 mb-1.5">ต้นทุน (Cost)</label>
                    <div className="space-y-2">
                        <label className="flex items-center gap-3 p-3 rounded-xl bg-blue-50 border border-blue-200 cursor-pointer hover:border-blue-300">
                            <input type="radio" name="cost-type" checked={costType === 'avg'} onChange={() => setCostType('avg')} className="accent-emerald-500" />
                            <div className="flex-1 flex justify-between items-center">
                                <span className="text-sm text-gray-700">ต้นทุนเฉลี่ย</span>
                                <span className="text-sm font-bold text-blue-700">฿{globalAvgCost.toFixed(2)}</span>
                            </div>
                        </label>
                        <label className="flex items-center gap-3 p-3 rounded-xl bg-purple-50 border border-purple-200 cursor-pointer hover:border-purple-300">
                            <input type="radio" name="cost-type" checked={costType === 'last'} onChange={() => setCostType('last')} className="accent-emerald-500" />
                            <div className="flex-1 flex justify-between items-center">
                                <span className="text-sm text-gray-700">ต้นทุนล่าสุด</span>
                                <span className="text-sm font-bold text-purple-700">฿{globalLastCost.toFixed(2)}</span>
                            </div>
                        </label>
                        <label className="flex items-center gap-3 p-3 rounded-xl bg-amber-50 border border-amber-200 cursor-pointer hover:border-amber-300">
                            <input type="radio" name="cost-type" checked={costType === 'custom'} onChange={() => setCostType('custom')} className="accent-emerald-500" />
                            <div className="flex-1 flex justify-between items-center gap-3">
                                <span className="text-sm text-gray-700">กรอกเอง</span>
                                {costType === 'custom' && (
                                    <input type="number" min={0} step="0.01" value={customCost}
                                        onChange={e => setCustomCost(e.target.value)}
                                        onFocus={e => { e.stopPropagation(); e.target.select(); }}
                                        className="w-32 px-3 py-1.5 rounded-xl border border-gray-200 text-sm text-right focus:ring-2 focus:ring-emerald-500 outline-none"
                                        onClick={e => e.stopPropagation()} />
                                )}
                            </div>
                        </label>
                    </div>
                </div>}

                <div className="grid grid-cols-2 gap-4 mb-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">ราคาขาย (Price)</label>
                        <input type="number" value={sellingPriceValue} onChange={e => setSellingPriceValue(e.target.value)}
                            onFocus={e => e.target.select()}
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                            min={0} step="0.01" placeholder="0.00" />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">Stock ขั้นต่ำ</label>
                        <input type="number" step="any" value={infoForm.minStock === 0 ? '' : infoForm.minStock} onChange={e => setInfoForm({ ...infoForm, minStock: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0 })}
                            onFocus={e => e.target.select()}
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                            min={0} placeholder="0" />
                    </div>
                </div>

                <div className="grid grid-cols-3 gap-4 mb-6">
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">หน่วยนับ (หน่วยหลัก)</label>
                        <input type="text" value={unitValue || product.unit} onChange={e => setUnitValue(e.target.value)}
                            list="unit-suggestions"
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                            placeholder="เช่น ถุง, ขวด, กก..." />
                        <datalist id="unit-suggestions">
                            {unitNames.map(u => <option key={u} value={u} />)}
                        </datalist>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">แต้ม/หน่วย</label>
                        <input type="number" value={pointsValue === '0' ? '' : pointsValue} onChange={e => setPointsValue(e.target.value)}
                            onFocus={e => e.target.select()}
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                            min={0} placeholder="0" />
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-4 mb-6">
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">📅 วันผลิต (MFG Date)</label>
                        <input
                            type="date"
                            value={infoForm.mfgDate || ''}
                            onChange={e => setInfoForm({ ...infoForm, mfgDate: e.target.value })}
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm bg-white text-gray-700"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1.5">⏳ วันหมดอายุ (EXP Date)</label>
                        <input
                            type="date"
                            value={infoForm.expDate || ''}
                            onChange={e => setInfoForm({ ...infoForm, expDate: e.target.value })}
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm bg-white text-gray-700"
                        />
                    </div>
                </div>

                {/* Save Button */}
                <button onClick={async () => {
                    if (!infoForm.code.trim()) { showAlert('กรุณาระบุรหัสสินค้า', 'error', 'ผิดพลาด'); return; }
                    if (!infoForm.name.trim()) { showAlert('กรุณาระบุชื่อสินค้า', 'error', 'ผิดพลาด'); return; }
                    if (dupBarcodeProduct && infoForm.barcode.trim()) {
                        showAlert(
                            `ไม่สามารถบันทึกได้ บาร์โค้ด "${infoForm.barcode.trim()}" ซ้ำกับสินค้า "${dupBarcodeProduct.name}" (รหัส: ${dupBarcodeProduct.code})`,
                            'error',
                            'บาร์โค้ดซ้ำ'
                        );
                        return;
                    }
                    setSavingInfo(true);
                    try {
                        let costVal = Number(product.cost);
                        if (costType === 'avg') costVal = globalAvgCost;
                        else if (costType === 'last') costVal = globalLastCost;
                        else if (costType === 'custom') costVal = parseFloat(customCost) || 0;

                        const updateData: Record<string, any> = {
                            code: infoForm.code.trim(),
                            barcode: infoForm.barcode?.trim() || null,
                            name: infoForm.name,
                            description: infoForm.description || null,
                            posNote: infoForm.posNote?.trim() || null,
                            brand: infoForm.brand || null,
                            packaging: infoForm.packaging || null,
                            price: parseFloat(sellingPriceValue) || 0,
                            unit: unitValue || product.unit,
                            pointsPerUnit: parseInt(pointsValue) || 0,
                            minStock: infoForm.minStock,
                            mfgDate: infoForm.mfgDate ? infoForm.mfgDate : null,
                            expDate: infoForm.expDate ? infoForm.expDate : null,
                        };
                        if (user?.role === 'ADMIN') {
                            updateData.cost = costVal;
                            updateData.costMethod = costType === 'avg' ? 'AVG' : costType === 'last' ? 'LAST' : 'MANUAL';
                        }
                        if (infoForm.productGroupId) {
                            updateData.productGroupId = infoForm.productGroupId;
                        } else {
                            updateData.productGroupId = null;
                        }

                        const res = await fetch(`/api/products/${id}`, {
                            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(updateData),
                        });
                        if (!res.ok) {
                            const err = await res.json().catch(() => ({}));
                            throw new Error(err.error || 'เกิดข้อผิดพลาด');
                        }
                        await refreshProduct();
                        showAlert('บันทึกข้อมูลสินค้าเรียบร้อย', 'success', 'สำเร็จ');
                    } catch (e: any) {
                        const errMsg = e.message || 'เกิดข้อผิดพลาด';
                        showAlert(errMsg, 'error', errMsg.includes('บาร์โค้ด') ? 'บาร์โค้ดซ้ำ' : 'ผิดพลาด');
                    }
                    finally { setSavingInfo(false); }
                }} disabled={savingInfo}
                    className="w-full py-3 rounded-xl bg-emerald-500 text-white font-medium hover:bg-emerald-600 disabled:opacity-50 transition-colors">
                    {savingInfo ? 'กำลังบันทึก...' : '💾 บันทึกข้อมูลสินค้า'}
                </button>
            </div>

            {/* Stock Summary */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-6">
                <div className="flex items-center justify-between mb-3">
                    <h2 className="font-semibold text-gray-800">📊 Stock รวม</h2>
                    <span className={`text-lg font-bold ${isLowStock ? 'text-red-600' : 'text-emerald-600'}`}>
                        {totalStock.toLocaleString()} {product.unit}
                        {isLowStock && <span className="text-xs ml-1">⚠️</span>}
                    </span>
                </div>
                {product.productStocks.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        {product.productStocks.map(ps => (
                            <div key={ps.id} className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs ${ps.quantity < product.minStock ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-600'}`}>
                                <span className="font-medium">🏭 {ps.warehouse.name}</span>
                                <span className="font-bold">{ps.quantity.toLocaleString()}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>



            {/* Units - Inline Rows */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-6">
                <div className="flex items-center justify-between mb-3">
                    <h2 className="font-semibold text-gray-800">📦 รูปแบบราคา</h2>
                    <button type="button"
                        onClick={() => {
                            setNewUnitRows(prev => [...prev, { unitName: '', conversionRate: 1, sellingPrice: 0, isBaseUnit: false }]);
                        }}
                        className="text-xs text-emerald-600 font-medium hover:underline">
                        + เพิ่มหน่วย
                    </button>
                </div>
                {((!product.productUnits || product.productUnits.length === 0) && newUnitRows.length === 0) ? (
                    <p className="text-sm text-gray-400 text-center py-4">ยังไม่มีรูปแบบราคา — เช่น ลัง, โหล ฯลฯ</p>
                ) : (
                    <div className="space-y-3">
                        {product.productUnits.map(unit => (
                            <div key={unit.id} className="flex items-center gap-3 p-3 rounded-xl border border-gray-200 bg-gray-50/50">
                                <div className="flex-1 min-w-0">
                                    <input type="text" value={unit.unitName}
                                        onChange={e => updateExistingUnit(unit.id, { unitName: e.target.value })}
                                        list="unit-name-suggestions"
                                        className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                                        placeholder="ชื่อหน่วย" />
                                </div>
                                <div className="w-24">
                                    <input type="number" value={Number(unit.conversionRate) || ''}
                                        onChange={e => updateExistingUnit(unit.id, { conversionRate: parseFloat(e.target.value) || 0 })}
                                        className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                                        placeholder="จำนวนสต้อกที่ตัดขาย" min={0.0001} step="0.0001" />
                                </div>
                                <div className="w-28">
                                    <input type="number" value={Number(unit.sellingPrice) || ''}
                                        onChange={e => updateExistingUnit(unit.id, { sellingPrice: parseFloat(e.target.value) || 0 })}
                                        className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                                        placeholder="ราคา" step="0.01" min={0} />
                                </div>
                                <button type="button" onClick={() => handleSaveExistingUnit(unit)}
                                    disabled={savingId === unit.id}
                                    className="text-blue-500 hover:text-blue-700 text-xs font-medium px-1 disabled:opacity-50">
                                    {savingId === unit.id ? '...' : '💾'}
                                </button>
                                <button type="button" onClick={() => handleDeleteUnit(unit)}
                                    className="text-red-400 hover:text-red-600 text-sm px-1 shrink-0">✕</button>
                            </div>
                        ))}
                        {newUnitRows.map((u, idx) => (
                            <div key={`new-${idx}`} className="flex items-center gap-3 p-3 rounded-xl border border-blue-200 bg-blue-50/30">
                                <div className="flex-1 min-w-0">
                                    <input type="text" value={u.unitName}
                                        onChange={e => { const nr = [...newUnitRows]; nr[idx] = { ...nr[idx], unitName: e.target.value }; setNewUnitRows(nr); }}
                                        list="unit-name-suggestions"
                                        className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                                        placeholder="ชื่อหน่วย (เช่น ถุง, ลัง)" />
                                </div>
                                <div className="w-24">
                                    <input type="number" value={u.conversionRate || ''}
                                        onChange={e => { const nr = [...newUnitRows]; nr[idx] = { ...nr[idx], conversionRate: parseFloat(e.target.value) || 0 }; setNewUnitRows(nr); }}
                                        className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                                        placeholder="จำนวนสต้อกที่ตัดขาย" min={0.0001} step="0.0001" />
                                </div>
                                <div className="w-28">
                                    <input type="number" value={u.sellingPrice || ''}
                                        onChange={e => { const nr = [...newUnitRows]; nr[idx] = { ...nr[idx], sellingPrice: parseFloat(e.target.value) || 0 }; setNewUnitRows(nr); }}
                                        className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                                        placeholder="ราคา" step="0.01" min={0} />
                                </div>
                                <button type="button" onClick={() => handleSaveNewUnit(u, idx)}
                                    disabled={savingId === `new-unit-${idx}`}
                                    className="text-emerald-500 hover:text-emerald-700 text-xs font-medium px-1 disabled:opacity-50">
                                    {savingId === `new-unit-${idx}` ? '...' : '💾'}
                                </button>
                                <button type="button" onClick={() => setNewUnitRows(prev => prev.filter((_, i) => i !== idx))}
                                    className="text-red-400 hover:text-red-600 text-sm px-1 shrink-0">✕</button>
                            </div>
                        ))}
                        <datalist id="unit-name-suggestions">
                            {unitNames.map(u => <option key={u} value={u} />)}
                        </datalist>
                        <p className="text-[10px] text-gray-400">* ระบุจำนวนสต้อกที่ตัดขาย ต่อ 1 หน่วยนี้ | กด 💾 เพื่อบันทึกแต่ละแถว</p>
                    </div>
                )}
            </div>

            {/* Pricing - Inline Rows */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-6">
                <div className="flex items-center justify-between mb-3">
                    <h2 className="font-semibold text-gray-800">💰 ราคาตามกลุ่มลูกค้า</h2>
                    <button type="button"
                        onClick={() => setNewPriceRows(prev => [...prev, { customerGroupId: '', productUnitId: '', price: 0 }])}
                        className="text-xs text-blue-600 font-medium hover:underline">
                        + เพิ่มราคา
                    </button>
                </div>
                {((!product.productPrices || product.productPrices.length === 0) && newPriceRows.length === 0) ? (
                    <p className="text-sm text-gray-400 text-center py-4">ยังไม่มีราคาเฉพาะกลุ่ม — จะใช้ราคาขายปกติ ({formatCurrency(Number(product.price))})</p>
                ) : (
                    <div className="space-y-3">
                        {product.productPrices.map(pp => (
                            <div key={pp.id} className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                                <select
                                    value={pp.customerGroupId}
                                    disabled
                                    className="flex-1 min-w-[120px] px-3 py-2.5 rounded-xl border border-gray-200 outline-none text-sm bg-gray-100 text-gray-500"
                                >
                                    <option>{pp.customerGroup.name}</option>
                                </select>
                                <select
                                    value={pp.productUnitId || ''}
                                    disabled
                                    className="w-28 px-3 py-2.5 rounded-xl border border-gray-200 outline-none text-sm bg-gray-100 text-gray-500"
                                >
                                    <option value="">{product.unit} (หลัก)</option>
                                    {pp.productUnit && <option value={pp.productUnit.id}>{pp.productUnit.unitName}</option>}
                                </select>
                                <input
                                    type="number"
                                    value={Number(pp.price) || ''}
                                    onChange={e => updateExistingPrice(pp.id, 'price', parseFloat(e.target.value) || 0)}
                                    className="w-28 px-3 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm"
                                    placeholder="0.00"
                                    step="0.01"
                                    min={0}
                                />
                                <span className="text-xs text-gray-400">บาท</span>
                                <button type="button" onClick={() => handleSaveExistingPrice(pp)}
                                    disabled={savingId === pp.id}
                                    className="text-blue-500 hover:text-blue-700 text-xs font-medium px-1 disabled:opacity-50">
                                    {savingId === pp.id ? '...' : '💾'}
                                </button>
                                <button type="button" onClick={() => handleDeletePrice(pp)}
                                    className="text-red-400 hover:text-red-600 text-sm px-1">✕</button>
                            </div>
                        ))}
                        {newPriceRows.map((p, idx) => (
                            <div key={`new-${idx}`} className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                                <select
                                    value={p.customerGroupId}
                                    onChange={e => {
                                        const newRows = [...newPriceRows];
                                        newRows[idx] = { ...newRows[idx], customerGroupId: e.target.value };
                                        setNewPriceRows(newRows);
                                    }}
                                    className="flex-1 min-w-[120px] px-3 py-2.5 rounded-xl border border-blue-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm bg-blue-50/50"
                                >
                                    <option value="">-- กลุ่มลูกค้า --</option>
                                    {customerGroups.map(g => (
                                        <option key={g.id} value={g.id}>
                                            {g.name}
                                        </option>
                                    ))}
                                </select>
                                <select
                                    value={p.productUnitId}
                                    onChange={e => {
                                        const newRows = [...newPriceRows];
                                        newRows[idx] = { ...newRows[idx], productUnitId: e.target.value };
                                        setNewPriceRows(newRows);
                                    }}
                                    className="w-28 px-3 py-2.5 rounded-xl border border-blue-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm bg-blue-50/50"
                                >
                                    <option value="">{product.unit} (หลัก)</option>
                                    {product.productUnits.map(u => (
                                        <option key={u.id} value={u.id}>{u.unitName}</option>
                                    ))}
                                </select>
                                <input
                                    type="number"
                                    value={p.price || ''}
                                    onChange={e => {
                                        const newRows = [...newPriceRows];
                                        newRows[idx] = { ...newRows[idx], price: parseFloat(e.target.value) || 0 };
                                        setNewPriceRows(newRows);
                                    }}
                                    className="w-28 px-3 py-2.5 rounded-xl border border-blue-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm bg-blue-50/50"
                                    placeholder="0.00"
                                    step="0.01"
                                    min={0}
                                />
                                <span className="text-xs text-gray-400">บาท</span>
                                <button type="button" onClick={() => handleSaveNewPrice(p, idx)}
                                    disabled={savingId === `new-price-${idx}`}
                                    className="text-emerald-500 hover:text-emerald-700 text-xs font-medium px-1 disabled:opacity-50">
                                    {savingId === `new-price-${idx}` ? '...' : '💾'}
                                </button>
                                <button type="button" onClick={() => setNewPriceRows(prev => prev.filter((_, i) => i !== idx))}
                                    className="text-red-400 hover:text-red-600 text-sm px-1">✕</button>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Volume / Tiered Pricing Section */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-6">
                <div className="flex items-center justify-between mb-2">
                    <div>
                        <h2 className="font-semibold text-gray-800 flex items-center gap-1.5">
                            <span>🪜</span> บันไดราคาตามจำนวน (Volume Pricing)
                        </h2>
                        <p className="text-xs text-gray-500 mt-0.5">
                            กำหนดราคาขายตามจำนวนการซื้อ เช่น 1-5 ชิ้น 500บ. / 6 ชิ้นขึ้นไป 480บ. (หรือซื้อ 2 ลังขึ้นไป ลังละ 5,640บ.)
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setNewTierRows(prev => [...prev, { productUnitId: '', minQuantity: 2, price: 0 }])}
                        className="text-xs text-emerald-600 font-medium hover:underline bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-200 transition-colors"
                    >
                        + เพิ่มขั้นราคา
                    </button>
                </div>

                {((!product.priceTiers || product.priceTiers.length === 0) && newTierRows.length === 0) ? (
                    <p className="text-sm text-gray-400 text-center py-4 border border-dashed border-gray-200 rounded-xl my-2">
                        ยังไม่ได้ตั้งบันไดราคา — สามารถกด "+ เพิ่มขั้นราคา" เพื่อตั้งราคาพิเศษตามจำนวนการซื้อได้
                    </p>
                ) : (
                    <div className="space-y-3 mt-3">
                        <div className="hidden sm:grid sm:grid-cols-12 gap-2 text-xs font-medium text-gray-400 px-2">
                            <div className="col-span-4">หน่วยนับ</div>
                            <div className="col-span-3">ซื้อตั้งแต่จำนวน (ขั้นต่ำ)</div>
                            <div className="col-span-3">ราคาต่อหน่วย (บาท)</div>
                            <div className="col-span-2 text-right">จัดการ</div>
                        </div>

                        {product.priceTiers?.map(tier => {
                            return (
                                <div key={tier.id} className="flex sm:grid sm:grid-cols-12 items-center gap-2 p-2.5 rounded-xl border border-gray-200 bg-gray-50/50 flex-wrap sm:flex-nowrap">
                                    <div className="sm:col-span-4 w-full sm:w-auto">
                                        <select
                                            value={tier.productUnitId || ''}
                                            onChange={e => updateExistingTier(tier.id, { productUnitId: e.target.value || null })}
                                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                                        >
                                            <option value="">{product.unit} (หน่วยหลัก)</option>
                                            {product.productUnits.map(u => (
                                                <option key={u.id} value={u.id}>{u.unitName} (อัตรา 1:{u.conversionRate})</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="sm:col-span-3 flex items-center gap-1.5 w-full sm:w-auto">
                                        <span className="text-xs text-gray-500 sm:hidden">ซื้อตั้งแต่:</span>
                                        <input
                                            type="number"
                                            step="any"
                                            value={tier.minQuantity || ''}
                                            onChange={e => updateExistingTier(tier.id, { minQuantity: parseFloat(e.target.value) || 0 })}
                                            min={0.0001}
                                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                                            placeholder="จำนวนขั้นต่ำ"
                                        />
                                        <span className="text-xs text-gray-400 shrink-0">ขึ้นไป</span>
                                    </div>
                                    <div className="sm:col-span-3 flex items-center gap-1.5 w-full sm:w-auto">
                                        <span className="text-xs text-gray-500 sm:hidden">ราคา:</span>
                                        <input
                                            type="number"
                                            value={Number(tier.price) || ''}
                                            onChange={e => updateExistingTier(tier.id, { price: parseFloat(e.target.value) || 0 })}
                                            min={0}
                                            step="0.01"
                                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
                                            placeholder="ราคาต่อหน่วย"
                                        />
                                        <span className="text-xs text-gray-400 shrink-0">บ.</span>
                                    </div>
                                    <div className="sm:col-span-2 flex items-center justify-end gap-1.5 w-full sm:w-auto">
                                        <button
                                            type="button"
                                            onClick={() => handleSaveExistingTier(tier)}
                                            disabled={savingId === tier.id}
                                            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-medium disabled:opacity-50 transition-colors"
                                        >
                                            {savingId === tier.id ? '...' : 'บันทึก'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteTier(tier)}
                                            className="text-red-400 hover:text-red-600 p-1.5 text-sm"
                                            title="ลบขั้นราคา"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                </div>
                            );
                        })}

                        {newTierRows.map((row, idx) => (
                            <div key={`new-tier-${idx}`} className="flex sm:grid sm:grid-cols-12 items-center gap-2 p-2.5 rounded-xl border border-emerald-300 bg-emerald-50/40 flex-wrap sm:flex-nowrap">
                                <div className="sm:col-span-4 w-full sm:w-auto">
                                    <select
                                        value={row.productUnitId}
                                        onChange={e => {
                                            const updated = [...newTierRows];
                                            updated[idx].productUnitId = e.target.value;
                                            setNewTierRows(updated);
                                        }}
                                        className="w-full px-3 py-2 rounded-lg border border-emerald-200 text-sm bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                                    >
                                        <option value="">{product.unit} (หน่วยหลัก)</option>
                                        {product.productUnits.map(u => (
                                            <option key={u.id} value={u.id}>{u.unitName} (อัตรา 1:{u.conversionRate})</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="sm:col-span-3 flex items-center gap-1.5 w-full sm:w-auto">
                                    <span className="text-xs text-gray-500 sm:hidden">ซื้อตั้งแต่:</span>
                                    <input
                                        type="number"
                                        step="any"
                                        value={row.minQuantity || ''}
                                        onChange={e => {
                                            const updated = [...newTierRows];
                                            updated[idx].minQuantity = parseFloat(e.target.value) || 0;
                                            setNewTierRows(updated);
                                        }}
                                        min={0.0001}
                                        className="w-full px-3 py-2 rounded-lg border border-emerald-200 text-sm bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                                        placeholder="จำนวนขั้นต่ำ เช่น 6"
                                    />
                                    <span className="text-xs text-gray-400 shrink-0">ขึ้นไป</span>
                                </div>
                                <div className="sm:col-span-3 flex items-center gap-1.5 w-full sm:w-auto">
                                    <span className="text-xs text-gray-500 sm:hidden">ราคา:</span>
                                    <input
                                        type="number"
                                        value={row.price || ''}
                                        onChange={e => {
                                            const updated = [...newTierRows];
                                            updated[idx].price = parseFloat(e.target.value) || 0;
                                            setNewTierRows(updated);
                                        }}
                                        min={0}
                                        step="0.01"
                                        className="w-full px-3 py-2 rounded-lg border border-emerald-200 text-sm bg-white outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
                                        placeholder="ราคาต่อหน่วย เช่น 480"
                                    />
                                    <span className="text-xs text-gray-400 shrink-0">บ.</span>
                                </div>
                                <div className="sm:col-span-2 flex items-center justify-end gap-1.5 w-full sm:w-auto">
                                    <button
                                        type="button"
                                        onClick={() => handleSaveNewTier(row, idx)}
                                        disabled={savingId === `new-tier-${idx}`}
                                        className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-medium disabled:opacity-50 transition-colors"
                                    >
                                        {savingId === `new-tier-${idx}` ? '...' : 'บันทึก'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setNewTierRows(prev => prev.filter((_, i) => i !== idx))}
                                        className="text-red-400 hover:text-red-600 p-1.5 text-sm"
                                    >
                                        ✕
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Tabs */}
            <div className="flex gap-1 mb-4 bg-gray-100 p-1 rounded-xl w-fit flex-wrap">
                <button
                    onClick={() => setActiveTab('stock')}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeTab === 'stock' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                >
                    📦 Stock ตามคลัง
                </button>
                <button
                    onClick={() => setActiveTab('gr')}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeTab === 'gr' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                >
                    📥 ประวัตินำเข้า {product.goodsReceiveItems && product.goodsReceiveItems.length > 0 && `(${product.goodsReceiveItems.length})`}
                </button>
                <button
                    onClick={() => setActiveTab('log')}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeTab === 'log' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                >
                    📋 ประวัติรับ-จ่าย
                </button>
                <button
                    onClick={() => setActiveTab('editLog')}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeTab === 'editLog' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                >
                    ✏️ ประวัติแก้ไข
                </button>
            </div>

            {/* Stock Tab */}
            {
                activeTab === 'stock' && (
                    <div className="space-y-4">
                        {product.productStocks.length === 0 ? (
                            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-8 text-center text-gray-400">
                                ยังไม่มี stock ในคลังสินค้า
                            </div>
                        ) : (
                            product.productStocks.map(stock => (
                                <div key={stock.id} className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="text-lg">🏭</span>
                                            <h3 className="text-sm font-semibold text-gray-700">{stock.warehouse.name}</h3>
                                        </div>
                                        <span className={`text-lg font-bold ${stock.quantity < product.minStock ? 'text-red-600' : 'text-emerald-600'}`}>
                                            {stock.quantity.toLocaleString()} {product.unit}
                                        </span>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                )
            }

            {/* Goods Receive / Import History Tab */}
            {
                activeTab === 'gr' && (
                    <div className="space-y-4">
                        {(!product.goodsReceiveItems || product.goodsReceiveItems.length === 0) ? (
                            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-8 text-center text-gray-400">
                                <p className="text-3xl mb-2">📥</p>
                                <p className="text-sm font-medium text-gray-600">ยังไม่มีประวัติการนำเข้าสินค้านี้จากใบรับสินค้า (GR)</p>
                                <p className="text-xs text-gray-400 mt-1">ประวัติจะแสดงเมื่อมีการรับสินค้าผ่านเมนู &ldquo;รับสินค้า (Goods Receive)&rdquo;</p>
                            </div>
                        ) : (
                            <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
                                <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
                                    <div>
                                        <h3 className="font-semibold text-gray-800 text-sm sm:text-base flex items-center gap-2">
                                            <span>📥</span>
                                            <span>ประวัติการนำเข้าสินค้า (Goods Receive)</span>
                                        </h3>
                                        <p className="text-xs text-gray-400 mt-0.5">
                                            รวมทั้งหมด {product.goodsReceiveItems.length} รายการรับเข้า
                                        </p>
                                    </div>
                                </div>

                                {/* Desktop Table */}
                                <div className="hidden md:block overflow-x-auto">
                                    <table className="w-full text-left text-sm">
                                        <thead>
                                            <tr className="bg-gray-50 border-b border-gray-100 text-gray-500 text-xs font-semibold">
                                                <th className="px-4 py-3">วันที่รับเข้า</th>
                                                <th className="px-4 py-3">เลขที่ใบรับ</th>
                                                <th className="px-4 py-3">ผู้ขาย / บริษัท</th>
                                                <th className="px-4 py-3">คลังสินค้า</th>
                                                <th className="px-4 py-3 text-right">จำนวน</th>
                                                {user?.role === 'ADMIN' && <th className="px-4 py-3 text-right">ต้นทุน/หน่วย</th>}
                                                <th className="px-4 py-3">เลขล็อต (Lot No.)</th>
                                                <th className="px-4 py-3">วันผลิต (MFG)</th>
                                                <th className="px-4 py-3">วันหมดอายุ (EXP)</th>
                                                <th className="px-4 py-3 text-center">สถานะ</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100 text-xs sm:text-sm">
                                            {product.goodsReceiveItems.map(item => {
                                                const expStatus = (() => {
                                                    if (!item.expDate) return null;
                                                    const today = new Date();
                                                    today.setHours(0, 0, 0, 0);
                                                    const exp = new Date(item.expDate);
                                                    const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
                                                    if (diffDays < 0) {
                                                        return { label: 'หมดอายุแล้ว', color: 'bg-red-50 text-red-700 border-red-200' };
                                                    }
                                                    if (diffDays <= 30) {
                                                        return { label: `ใกล้หมดอายุ (${diffDays} วัน)`, color: 'bg-amber-50 text-amber-700 border-amber-200' };
                                                    }
                                                    return { label: 'ปกติ', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
                                                })();

                                                const isVoided = item.goodsReceive.status === 'CANCELLED' || item.goodsReceive.status === 'REJECTED';

                                                return (
                                                    <tr key={item.id} className={`hover:bg-gray-50/50 transition-colors ${isVoided ? 'opacity-65 bg-gray-50/50' : ''}`}>
                                                        <td className="px-4 py-3 text-gray-700 whitespace-nowrap">
                                                            {formatDate(item.goodsReceive.receivedDate)}
                                                        </td>
                                                        <td className="px-4 py-3 font-medium whitespace-nowrap">
                                                            <Link
                                                                href={`/goods-receive/${item.goodsReceive.id}`}
                                                                className={`hover:underline font-mono font-semibold ${isVoided ? 'text-gray-400 line-through' : 'text-emerald-600 hover:text-emerald-700'}`}
                                                            >
                                                                {item.goodsReceive.grNumber}
                                                            </Link>
                                                            {item.goodsReceive.status === 'CANCELLED' && item.goodsReceive.cancelReason && (
                                                                <p className="text-[11px] text-rose-600 mt-0.5 max-w-[200px] truncate" title={item.goodsReceive.cancelReason}>
                                                                    เหตุผล: {item.goodsReceive.cancelReason}
                                                                </p>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-3 text-gray-600">
                                                            {item.goodsReceive.vendor?.name || '-'}
                                                        </td>
                                                        <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                                                            {item.warehouse?.name || '-'}
                                                        </td>
                                                        <td className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${isVoided ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                                                            +{item.quantity.toLocaleString()} {product.unit}
                                                        </td>
                                                        {user?.role === 'ADMIN' && (() => {
                                                            const rawUnit = Number(item.unitCost);
                                                            const headerNet = Math.max(
                                                                0,
                                                                Number(item.goodsReceive.totalAmount ?? 0) -
                                                                    Number(item.goodsReceive.vatAmount ?? 0)
                                                            );
                                                            const headerDisc = Number(item.goodsReceive.discount ?? 0);
                                                            const discRatio =
                                                                headerDisc > 0 && headerNet + headerDisc > 0
                                                                    ? Math.max(0, Math.min(1, headerNet / (headerNet + headerDisc)))
                                                                    : 1;
                                                            const netUnit = computeEffectiveGrItemUnitCost(item, discRatio);
                                                            const hasDisc = Math.round(netUnit * 100) < Math.round(rawUnit * 100);
                                                            return (
                                                                <td className={`px-4 py-3 text-right whitespace-nowrap ${isVoided ? 'text-gray-400 line-through' : 'text-gray-600'}`}>
                                                                    <div>{formatCurrency(rawUnit)}</div>
                                                                    {hasDisc && (
                                                                        <div className="text-[11px] text-emerald-600 font-medium">
                                                                            สุทธิ {formatCurrency(netUnit)}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                            );
                                                        })()}
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            {item.lotNo ? (
                                                                <span className="font-mono text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-800 border border-gray-200">
                                                                    {item.lotNo}
                                                                </span>
                                                            ) : (
                                                                <span className="text-gray-400">-</span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                                                            {item.mfgDate ? formatDate(item.mfgDate) : <span className="text-gray-400">-</span>}
                                                        </td>
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            {item.expDate ? (
                                                                <div className="flex flex-col items-start gap-1">
                                                                    <span className="text-gray-700 font-medium">{formatDate(item.expDate)}</span>
                                                                    {expStatus && !isVoided && (
                                                                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${expStatus.color}`}>
                                                                            {expStatus.label}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <span className="text-gray-400">-</span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-3 text-center whitespace-nowrap">
                                                            {item.goodsReceive.status === 'APPROVED' && (
                                                                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                                                                    อนุมัติแล้ว
                                                                </span>
                                                            )}
                                                            {item.goodsReceive.status === 'PENDING' && (
                                                                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                                                                    รออนุมัติ
                                                                </span>
                                                            )}
                                                            {item.goodsReceive.status === 'REJECTED' && (
                                                                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800">
                                                                    ปฏิเสธ
                                                                </span>
                                                            )}
                                                            {item.goodsReceive.status === 'CANCELLED' && (
                                                                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">
                                                                    ยกเลิกแล้ว
                                                                </span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Mobile Card List */}
                                <div className="md:hidden divide-y divide-gray-100">
                                    {product.goodsReceiveItems.map(item => {
                                        const expStatus = (() => {
                                            if (!item.expDate) return null;
                                            const today = new Date();
                                            today.setHours(0, 0, 0, 0);
                                            const exp = new Date(item.expDate);
                                            const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
                                            if (diffDays < 0) {
                                                return { label: 'หมดอายุแล้ว', color: 'bg-red-50 text-red-700 border-red-200' };
                                            }
                                            if (diffDays <= 30) {
                                                return { label: `ใกล้หมด (${diffDays} วัน)`, color: 'bg-amber-50 text-amber-700 border-amber-200' };
                                            }
                                            return { label: 'ปกติ', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
                                        })();

                                        const isVoided = item.goodsReceive.status === 'CANCELLED' || item.goodsReceive.status === 'REJECTED';

                                        return (
                                            <div key={item.id} className={`p-4 space-y-2 ${isVoided ? 'opacity-65 bg-gray-50/50' : ''}`}>
                                                <div className="flex items-center justify-between">
                                                    <Link
                                                        href={`/goods-receive/${item.goodsReceive.id}`}
                                                        className={`text-sm font-bold font-mono hover:underline ${isVoided ? 'text-gray-400 line-through' : 'text-emerald-600'}`}
                                                    >
                                                        {item.goodsReceive.grNumber}
                                                    </Link>
                                                    {item.goodsReceive.status === 'APPROVED' && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                                                            อนุมัติแล้ว
                                                        </span>
                                                    )}
                                                    {item.goodsReceive.status === 'PENDING' && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                                                            รออนุมัติ
                                                        </span>
                                                    )}
                                                    {item.goodsReceive.status === 'REJECTED' && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-800">
                                                            ปฏิเสธ
                                                        </span>
                                                    )}
                                                    {item.goodsReceive.status === 'CANCELLED' && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800">
                                                            ยกเลิกแล้ว
                                                        </span>
                                                    )}
                                                </div>
                                                {item.goodsReceive.status === 'CANCELLED' && item.goodsReceive.cancelReason && (
                                                    <p className="text-[11px] text-rose-600">❌ เหตุผลยกเลิก: {item.goodsReceive.cancelReason}</p>
                                                )}
                                                <div className="flex justify-between text-xs text-gray-500">
                                                    <span>📅 {formatDate(item.goodsReceive.receivedDate)}</span>
                                                    <span className={`font-semibold ${isVoided ? 'text-gray-400 line-through' : 'text-gray-800'}`}>+{item.quantity.toLocaleString()} {product.unit}</span>
                                                </div>
                                                <div className="text-xs text-gray-600 flex justify-between">
                                                    <span>🏢 {item.goodsReceive.vendor?.name || '-'}</span>
                                                    <span>📦 {item.warehouse?.name}</span>
                                                </div>
                                                {user?.role === 'ADMIN' && (() => {
                                                    const rawUnit = Number(item.unitCost);
                                                    const headerNet = Math.max(
                                                        0,
                                                        Number(item.goodsReceive.totalAmount ?? 0) -
                                                            Number(item.goodsReceive.vatAmount ?? 0)
                                                    );
                                                    const headerDisc = Number(item.goodsReceive.discount ?? 0);
                                                    const discRatio =
                                                        headerDisc > 0 && headerNet + headerDisc > 0
                                                            ? Math.max(0, Math.min(1, headerNet / (headerNet + headerDisc)))
                                                            : 1;
                                                    const netUnit = computeEffectiveGrItemUnitCost(item, discRatio);
                                                    const hasDisc = Math.round(netUnit * 100) < Math.round(rawUnit * 100);
                                                    return (
                                                        <div className="text-xs flex justify-between items-center text-gray-600">
                                                            <span>ต้นทุน/หน่วย: {formatCurrency(rawUnit)}</span>
                                                            {hasDisc && (
                                                                <span className="text-[11px] font-medium text-emerald-600">
                                                                    สุทธิ {formatCurrency(netUnit)}
                                                                </span>
                                                            )}
                                                        </div>
                                                    );
                                                })()}
                                                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-gray-100 text-xs">
                                                    <div>
                                                        <span className="text-gray-400">เลขล็อต: </span>
                                                        <span className="font-mono font-medium text-gray-700">{item.lotNo || '-'}</span>
                                                    </div>
                                                    <div>
                                                        <span className="text-gray-400">วันผลิต: </span>
                                                        <span className="text-gray-700">{item.mfgDate ? formatDate(item.mfgDate) : '-'}</span>
                                                    </div>
                                                    <div className="col-span-2 flex items-center justify-between">
                                                        <div>
                                                            <span className="text-gray-400">วันหมดอายุ: </span>
                                                            <span className="font-medium text-gray-800">{item.expDate ? formatDate(item.expDate) : '-'}</span>
                                                        </div>
                                                        {expStatus && (
                                                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${expStatus.color}`}>
                                                                {expStatus.label}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                )
            }

            {/* Log Tab */}
            {
                activeTab === 'log' && (
                    <div className="space-y-3">
                        {/* Date Filter */}
                        <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4">
                            <div className="flex flex-wrap items-end gap-3">
                                <div>
                                    <label className="text-xs text-gray-400 mb-1 block">จากวันที่</label>
                                    <input type="date" value={txDateFrom} onChange={e => setTxDateFrom(e.target.value)}
                                        className="px-3 py-2 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none" />
                                </div>
                                <div>
                                    <label className="text-xs text-gray-400 mb-1 block">ถึงวันที่</label>
                                    <input type="date" value={txDateTo} onChange={e => setTxDateTo(e.target.value)}
                                        className="px-3 py-2 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none" />
                                </div>
                                <button onClick={() => refetchTransactions(txDateFrom, txDateTo)}
                                    disabled={txLoading}
                                    className="px-4 py-2 rounded-lg bg-emerald-500 text-white text-sm font-medium hover:bg-emerald-600 disabled:opacity-50 transition-colors">
                                    {txLoading ? '…' : '🔍 ค้นหา'}
                                </button>
                                <div className="flex gap-1 ml-auto">
                                    {[{ label: '7 วัน', days: 7 }, { label: '30 วัน', days: 30 }, { label: '90 วัน', days: 90 }].map(opt => {
                                        const from = new Date(); from.setDate(from.getDate() - opt.days);
                                        return (
                                            <button key={opt.days} onClick={() => {
                                                const f = from.toISOString().slice(0, 10);
                                                const t = new Date().toISOString().slice(0, 10);
                                                setTxDateFrom(f); setTxDateTo(t);
                                                refetchTransactions(f, t);
                                            }}
                                                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors">
                                                {opt.label}
                                            </button>
                                        );
                                    })}
                                    <button onClick={() => {
                                        setTxDateFrom(''); setTxDateTo('');
                                        refetchTransactions('', '');
                                    }}
                                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors">
                                        ทั้งหมด
                                    </button>
                                </div>
                            </div>
                            <div className="flex items-start gap-1.5 mt-2 px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg">
                                <span className="text-blue-500 mt-0.5">ℹ️</span>
                                <p className="text-xs text-blue-700">
                                    คอลัมน์คงเหลือคำนวณจากสต็อกรวมปัจจุบัน ({totalStock.toLocaleString()}) และสต็อกแยกแต่ละคลัง ย้อนกลับตามรายการทำธุรกรรม
                                </p>
                            </div>
                        </div>

                        <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
                            {product.stockTransactions.length === 0 ? (
                                <div className="p-8 text-center text-gray-400">ยังไม่มีประวัติสินค้า</div>
                            ) : (
                                <>
                                    {/* Desktop Table */}
                                    <div className="hidden sm:block overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead>
                                                <tr className="bg-gray-50 border-b border-gray-100">
                                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">วันที่</th>
                                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">ประเภท</th>
                                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">คลัง</th>
                                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 whitespace-nowrap">จำนวน</th>
                                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 whitespace-nowrap">คงเหลือในคลัง</th>
                                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 whitespace-nowrap">คงเหลือรวม</th>
                                                    {user?.role === 'ADMIN' && <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 whitespace-nowrap">ต้นทุน/หน่วย</th>}
                                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 whitespace-nowrap">ราคาขาย</th>
                                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">Lot No.</th>
                                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">อ้างอิง</th>
                                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap min-w-[120px]">ผู้ทำรายการ</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-gray-50">
                                                {(() => {
                                                    // Current stock per warehouse:
                                                    const warehouseBalances: Record<string, number> = {};
                                                    product.productStocks.forEach(ps => {
                                                        warehouseBalances[ps.warehouse.id] = ps.quantity;
                                                    });

                                                    // Adjust for transactions after filter:
                                                    if (product.txSumAfterFilterPerWarehouse) {
                                                        Object.entries(product.txSumAfterFilterPerWarehouse).forEach(([whId, qty]) => {
                                                            if (warehouseBalances[whId] !== undefined) {
                                                                warehouseBalances[whId] = roundQty(warehouseBalances[whId] - qty);
                                                            }
                                                        });
                                                    }

                                                    // Compute accurate starting balance for total:
                                                    const startingBalance = roundQty(totalStock - (product.txSumAfterFilter ?? 0));
                                                    let balance = startingBalance;

                                                    // Maps transaction ID to calculated balances
                                                    const calculatedBalances: Record<string, { warehouseBalance: number; totalBalance: number }> = {};

                                                    // Traverse from newest to oldest to build chronological balances
                                                    product.stockTransactions.forEach(tx => {
                                                        const currentTotalBalance = roundQty(balance);
                                                        const currentWarehouseBalance = roundQty(warehouseBalances[tx.warehouseId] ?? 0);

                                                        calculatedBalances[tx.id] = {
                                                            warehouseBalance: currentWarehouseBalance,
                                                            totalBalance: currentTotalBalance
                                                        };

                                                        // Reverse the effect: subtract this transaction's quantity
                                                        const isOut = tx.quantity < 0;
                                                        const absQty = Math.abs(tx.quantity);

                                                        balance = roundQty(balance + (isOut ? absQty : -absQty));
                                                        if (warehouseBalances[tx.warehouseId] !== undefined) {
                                                            warehouseBalances[tx.warehouseId] = roundQty(warehouseBalances[tx.warehouseId] + (isOut ? absQty : -absQty));
                                                        }
                                                    });

                                                    return product.stockTransactions.map(tx => {
                                                        const info = txTypeLabels[tx.type] || { label: tx.type, color: 'text-gray-700 bg-gray-50', icon: '📋' };
                                                        const isOut = tx.quantity < 0;
                                                        const balances = calculatedBalances[tx.id] || { warehouseBalance: 0, totalBalance: 0 };
                                                        return (
                                                            <tr key={tx.id} className="hover:bg-gray-50">
                                                                <td className="px-4 py-3 text-sm text-gray-600 whitespace-nowrap">{formatDateTime(tx.createdAt)}</td>
                                                                <td className="px-4 py-3 whitespace-nowrap">
                                                                    <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg ${info.color}`}>
                                                                        {info.icon} {info.label}
                                                                    </span>
                                                                </td>
                                                                <td className="px-4 py-3 text-sm text-gray-600 whitespace-nowrap">{tx.warehouse.name}</td>
                                                                <td className="px-4 py-3 text-sm text-right whitespace-nowrap">
                                                                    <span className={isOut ? 'text-red-600' : 'text-emerald-600'}>
                                                                        {isOut ? '-' : '+'}
                                                                        {Math.abs(tx.quantity).toLocaleString()} {product.unit}
                                                                    </span>
                                                                </td>
                                                                <td className="px-4 py-3 text-sm text-right font-medium text-gray-700 whitespace-nowrap">
                                                                    {balances.warehouseBalance.toLocaleString()}
                                                                </td>
                                                                <td className="px-4 py-3 text-sm text-right font-medium text-gray-700 whitespace-nowrap">
                                                                    {balances.totalBalance.toLocaleString()}
                                                                </td>
                                                                {user?.role === 'ADMIN' && <td className="px-4 py-3 text-sm text-gray-800 text-right whitespace-nowrap">
                                                                    {(tx.type === 'SALE' || tx.type === 'SALE_CANCEL' || tx.type === 'SALE_RETURN')
                                                                        ? (tx.actualCost != null ? formatCurrency(tx.actualCost) : <span className="text-gray-300">-</span>)
                                                                        : formatCurrency(Number(tx.unitCost))}
                                                                </td>}
                                                                <td className="px-4 py-3 text-sm text-right whitespace-nowrap">
                                                                    {tx.type === 'SALE' || tx.type === 'SALE_CANCEL' || tx.type === 'SALE_RETURN'
                                                                        ? <span className="text-blue-600 font-medium">{formatCurrency(tx.sellingPrice ?? Number(tx.unitCost))}</span>
                                                                        : <span className="text-gray-300">-</span>}
                                                                </td>
                                                                <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                                                                    {tx.lotNo ? <span className="bg-purple-50 text-purple-700 px-2 py-0.5 rounded font-medium">{tx.lotNo}</span> : <span className="text-gray-300">-</span>}
                                                                </td>
                                                                <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                                                                    {tx.reference && <span className="bg-gray-100 px-2 py-0.5 rounded">{tx.reference}</span>}
                                                                    {tx.notes && <p className="text-gray-400 mt-0.5">{tx.notes}</p>}
                                                                </td>
                                                                <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">
                                                                    {tx.user?.name || <span className="text-gray-300">-</span>}
                                                                </td>
                                                            </tr>
                                                        );
                                                    });
                                                })()}
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* Mobile Cards */}
                                    <div className="sm:hidden divide-y divide-gray-50">
                                        {(() => {
                                             // Current stock per warehouse:
                                             const warehouseBalances: Record<string, number> = {};
                                             product.productStocks.forEach(ps => {
                                                 warehouseBalances[ps.warehouse.id] = ps.quantity;
                                             });

                                             // Adjust for transactions after filter:
                                             if (product.txSumAfterFilterPerWarehouse) {
                                                 Object.entries(product.txSumAfterFilterPerWarehouse).forEach(([whId, qty]) => {
                                                     if (warehouseBalances[whId] !== undefined) {
                                                         warehouseBalances[whId] = roundQty(warehouseBalances[whId] - qty);
                                                     }
                                                 });
                                             }

                                             // Compute accurate starting balance for total:
                                             const startingBalance = roundQty(totalStock - (product.txSumAfterFilter ?? 0));
                                             let balance = startingBalance;

                                             // Maps transaction ID to calculated balances
                                             const calculatedBalances: Record<string, { warehouseBalance: number; totalBalance: number }> = {};

                                             // Traverse from newest to oldest to build chronological balances
                                             product.stockTransactions.forEach(tx => {
                                                 const currentTotalBalance = roundQty(balance);
                                                 const currentWarehouseBalance = roundQty(warehouseBalances[tx.warehouseId] ?? 0);

                                                 calculatedBalances[tx.id] = {
                                                     warehouseBalance: currentWarehouseBalance,
                                                     totalBalance: currentTotalBalance
                                                 };

                                                 // Reverse the effect
                                                 const isOut = tx.quantity < 0;
                                                 const absQty = Math.abs(tx.quantity);

                                                 balance = roundQty(balance + (isOut ? absQty : -absQty));
                                                 if (warehouseBalances[tx.warehouseId] !== undefined) {
                                                     warehouseBalances[tx.warehouseId] = roundQty(warehouseBalances[tx.warehouseId] + (isOut ? absQty : -absQty));
                                                 }
                                             });

                                             return product.stockTransactions.map(tx => {
                                                 const info = txTypeLabels[tx.type] || { label: tx.type, color: 'text-gray-700 bg-gray-50', icon: '📋' };
                                                 const isOut = tx.quantity < 0;
                                                 const balances = calculatedBalances[tx.id] || { warehouseBalance: 0, totalBalance: 0 };
                                                 return (
                                                     <div key={tx.id} className="p-4">
                                                         <div className="flex items-center justify-between mb-2">
                                                             <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg ${info.color}`}>
                                                                 {info.icon} {info.label}
                                                             </span>
                                                             <span className={`text-sm font-bold ${isOut ? 'text-red-600' : 'text-emerald-600'}`}>
                                                                 {isOut ? '-' : '+'}
                                                                 {Math.abs(tx.quantity).toLocaleString()} {product.unit}
                                                             </span>
                                                         </div>
                                                         <div className="flex justify-between text-xs text-gray-500">
                                                             <span>{formatDateTime(tx.createdAt)}</span>
                                                             <span>{tx.warehouse.name}</span>
                                                         </div>
                                                         <div className="flex justify-between text-xs text-gray-600 mt-1.5 font-medium">
                                                             <span>คงเหลือในคลัง: <strong className="text-gray-800">{balances.warehouseBalance.toLocaleString()}</strong></span>
                                                             <span>คงเหลือรวม: <strong className="text-gray-800">{balances.totalBalance.toLocaleString()}</strong></span>
                                                         </div>
                                                         <div className="flex justify-between text-xs text-gray-500 mt-1">
                                                             <span>
                                                                 {(tx.type === 'SALE' || tx.type === 'SALE_CANCEL' || tx.type === 'SALE_RETURN')
                                                                     ? <span className="text-blue-600 font-medium">ราคาขาย {formatCurrency(tx.sellingPrice ?? Number(tx.unitCost))}</span>
                                                                     : (user?.role === 'ADMIN' ? <>@ {formatCurrency(Number(tx.unitCost))}</> : null)}
                                                             </span>
                                                             {tx.reference && <span className="bg-gray-100 px-2 py-0.5 rounded">{tx.reference}</span>}
                                                         </div>
                                                         {tx.lotNo && <p className="text-xs text-purple-600 mt-1">📋 Lot: {tx.lotNo}</p>}
                                                         {tx.notes && <p className="text-xs text-gray-400 mt-1">{tx.notes}</p>}
                                                         {tx.user && <p className="text-xs text-blue-500 mt-1">👤 {tx.user.name}</p>}
                                                     </div>
                                                 );
                                             });
                                         })()}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                )
            }

            {/* Edit Log Tab */}
            {
                activeTab === 'editLog' && (
                    <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
                        {(!product.productLogs || product.productLogs.length === 0) ? (
                            <div className="p-8 text-center text-gray-400">ยังไม่มีประวัติการแก้ไข</div>
                        ) : (
                            <>
                                {/* Desktop Table */}
                                <div className="hidden sm:block">
                                    <table className="w-full">
                                        <thead>
                                            <tr className="bg-gray-50 border-b border-gray-100">
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">วันที่</th>
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">ฟิลด์</th>
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">ค่าเดิม</th>
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">ค่าใหม่</th>
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">ผู้แก้ไข</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-50">
                                            {product.productLogs.map(log => (
                                                <tr key={log.id} className="hover:bg-gray-50">
                                                    <td className="px-4 py-3 text-sm text-gray-600">{formatDateTime(log.createdAt)}</td>
                                                    <td className="px-4 py-3">
                                                        <span className="inline-flex items-center text-xs font-medium px-2 py-1 rounded-lg bg-blue-50 text-blue-700">
                                                            {log.field || log.action}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-sm text-gray-500">
                                                        {log.oldValue ? (
                                                            <span className="bg-red-50 text-red-600 px-2 py-0.5 rounded text-xs">{log.oldValue.length > 50 ? log.oldValue.slice(0, 50) + '...' : log.oldValue}</span>
                                                        ) : <span className="text-gray-300">-</span>}
                                                    </td>
                                                    <td className="px-4 py-3 text-sm text-gray-500">
                                                        {log.newValue ? (
                                                            <span className="bg-emerald-50 text-emerald-600 px-2 py-0.5 rounded text-xs">{log.newValue.length > 50 ? log.newValue.slice(0, 50) + '...' : log.newValue}</span>
                                                        ) : <span className="text-gray-300">-</span>}
                                                    </td>
                                                    <td className="px-4 py-3 text-xs text-gray-600">
                                                        {log.user?.name || <span className="text-gray-300">-</span>}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Mobile Cards */}
                                <div className="sm:hidden divide-y divide-gray-50">
                                    {product.productLogs.map(log => (
                                        <div key={log.id} className="p-4">
                                            <div className="flex items-center justify-between mb-2">
                                                <span className="inline-flex items-center text-xs font-medium px-2 py-1 rounded-lg bg-blue-50 text-blue-700">
                                                    {log.field || log.action}
                                                </span>
                                                <span className="text-xs text-gray-400">{formatDateTime(log.createdAt)}</span>
                                            </div>
                                            {log.details && <p className="text-sm text-gray-700 mb-1">{log.details}</p>}
                                            {log.user && <p className="text-xs text-blue-500">👤 {log.user.name}</p>}
                                        </div>
                                    ))}
                                </div>
                            </>
                        )}
                    </div>
                )
            }

            <AlertModal
                open={alertModal.open}
                onClose={() => setAlertModal(prev => ({ ...prev, open: false }))}
                message={alertModal.message}
                type={alertModal.type}
                title={alertModal.title}
            />


        </div >
    );
}
