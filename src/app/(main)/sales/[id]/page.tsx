'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { updateSale, cancelSale } from '@/app/actions/sales';
import { createSaleReturn } from '@/app/actions/sale-returns';
import StatusBadge from '@/components/StatusBadge';
import ConfirmModal from '@/components/ConfirmModal';
import AlertModal from '@/components/AlertModal';
import PosDiscountInput from '@/components/pos/PosDiscountInput';
import { resolveDiscountInputToFields, roundMoney, type DiscountMode } from '@/lib/gr-discount-math';
import { formatCurrency, formatDateTime, formatNumber, roundQty, cleanSearchText } from '@/lib/utils';
import { useUser } from '@/hooks/useUser';

interface SaleReturnData {
    id: string; returnNumber: string; reason: string | null; totalAmount: string; createdAt: string;
    createdBy: { name: string };
    items: {
        id: string; saleItemId: string; quantity: number; unitPrice: string; totalPrice: string;
        product: { name: string; code: string; unit: string };
        warehouse: { name: string };
    }[];
}

interface SaleEditLogData {
    id: string; action: string; changes: Record<string, any>; createdAt: string;
    user: { name: string };
}

interface DebtPaymentData {
    id: string; amount: string; method: string; dueDate?: string | null; note: string | null; bankAccountId?: string | null; paidAt: string;
}

interface SaleDetail {
    id: string; saleNumber: string; status: string;
    totalAmount: string; discount: string; vatRate?: string | number; vatAmount?: string | number; totalPoints: number; createdAt: string;
    customerId: string | null;
    notes: string | null;
    paymentMethod: string | null;
    payments: { method: string; amount: number; bankAccountId?: string | null; dueDate?: string | null }[] | null;
    creditDueDate: string | null;
    customer: { name: string; phone: string } | null;
    createdBy: { name: string };
    items: {
        id: string; quantity: number; unitPrice: string; totalPrice: string; discount: string; points: number;
        unitName: string | null;
        conversionRate?: string | number;
        productId: string; warehouseId: string;
        product: { name: string; code: string; unit: string; productUnits: { unitName: string; conversionRate: string }[] };
        warehouse: { name: string };
    }[];
    saleReturns: SaleReturnData[];
    saleEditLogs: SaleEditLogData[];
    debtPayments: DebtPaymentData[];
    debtInterests: { id: string; amount: string }[];
}

interface ProductUnitInfo { id: string; unitName: string; conversionRate: string; sellingPrice: string; isBaseUnit: boolean; }
interface Product { id: string; code: string; barcode?: string | null; name: string; unit: string; price: string; pointsPerUnit: number; brand?: string | null; productStocks: { warehouseId: string; quantity: number }[]; productUnits: ProductUnitInfo[]; }
interface Warehouse { id: string; name: string; }
interface Customer { id: string; name: string; phone: string; }

interface EditItem {
    id?: string;
    returnedQty?: number;
    productId: string;
    warehouseId: string;
    quantity: number;
    unitPrice: number;
    points: number;
    itemDiscount: number;
    itemDiscountMode: DiscountMode;
    itemDiscountInput: string;
    // Unit fields
    selectedUnitId: string;
    selectedUnitName: string;
    conversionRate: number;
    productUnits: ProductUnitInfo[];
}

interface ReturnItem {
    saleItemId: string;
    productId: string;
    warehouseId: string;
    productName: string;
    unit: string;
    maxQty: number;
    unitPrice: number;
    returnQty: number;
}

function SaleItemProductPicker({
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

    const searchTokens = cleanSearchText(search).toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = products.filter(p => {
        if (searchTokens.length === 0) return true;
        const name = cleanSearchText(p.name).toLowerCase();
        const code = (p.code || '').toLowerCase();
        const barcode = (p.barcode || '').toLowerCase();
        const brand = cleanSearchText(p.brand).toLowerCase();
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
                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white text-left flex items-center justify-between gap-2 hover:border-gray-300 transition-colors"
            >
                <span className={selected ? 'text-gray-800 truncate' : 'text-gray-400 truncate'}>
                    {selected ? `${selected.name} (${selected.code})` : '-- เลือกสินค้า --'}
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

export default function SaleDetailPage() {
    const params = useParams();
    const router = useRouter();
    const id = params.id as string;
    const user = useUser();

    const [sale, setSale] = useState<SaleDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [isEditing, setIsEditing] = useState(false);

    // Edit state
    const [items, setItems] = useState<EditItem[]>([]);
    const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
    const [customerSearchText, setCustomerSearchText] = useState<string>('');
    const [showCustomerDropdown, setShowCustomerDropdown] = useState<boolean>(false);
    const [editNotes, setEditNotes] = useState<string>('');
    const [editBillDiscountMode, setEditBillDiscountMode] = useState<DiscountMode>('AMOUNT');
    const [editBillDiscountInput, setEditBillDiscountInput] = useState<string>('');
    const [editVatRate, setEditVatRate] = useState<number>(0);
    const [editCreditDueDate, setEditCreditDueDate] = useState<string>('');
    const [saving, setSaving] = useState(false);

    // Reference data
    const [products, setProducts] = useState<Product[]>([]);
    const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
    const [customers, setCustomers] = useState<Customer[]>([]);
    const [bankAccounts, setBankAccounts] = useState<any[]>([]);

    // Modals
    const [showDelete, setShowDelete] = useState(false);
    const [showA4Menu, setShowA4Menu] = useState(false);
    const [actionLoading, setActionLoading] = useState('');
    const [alertModal, setAlertModal] = useState<{ open: boolean; message: string; type: 'success' | 'error'; title?: string }>({ open: false, message: '', type: 'error' });

    // Return state
    const [showReturnModal, setShowReturnModal] = useState(false);
    const [returnItems, setReturnItems] = useState<ReturnItem[]>([]);
    const [returnReason, setReturnReason] = useState('');
    const [returnSaving, setReturnSaving] = useState(false);

    const showAlert = useCallback((message: string, type: 'success' | 'error' = 'error', title?: string) => {
        setAlertModal({ open: true, message, type, title });
    }, []);

    const fetchSale = useCallback(async () => {
        const data = await fetch(`/api/sales/${id}`, { cache: 'no-store' }).then(r => r.json());
        setSale(data);
        setLoading(false);
    }, [id]);

    useEffect(() => { fetchSale(); }, [fetchSale]);

    useEffect(() => {
        fetch('/api/bank-accounts')
            .then(res => res.json())
            .then(data => setBankAccounts(data))
            .catch(() => {});
    }, []);

    // Live search customers from API when typing/pasting in edit mode
    const customerSearchTimer = useRef<NodeJS.Timeout | null>(null);
    const customerDropdownRef = useRef<HTMLDivElement | null>(null);
    const a4MenuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target as Node)) {
                setShowCustomerDropdown(false);
            }
            if (a4MenuRef.current && !a4MenuRef.current.contains(e.target as Node)) {
                setShowA4Menu(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    useEffect(() => {
        if (!isEditing) return;
        if (customerSearchTimer.current) clearTimeout(customerSearchTimer.current);
        const query = selectedCustomerId ? '' : cleanSearchText(customerSearchText);
        customerSearchTimer.current = setTimeout(async () => {
            try {
                const res = await fetch(`/api/customers?search=${encodeURIComponent(query)}`, { cache: 'no-store' });
                const data = await res.json();
                if (Array.isArray(data)) setCustomers(data);
            } catch { /* ignore */ }
        }, 120);
        return () => { if (customerSearchTimer.current) clearTimeout(customerSearchTimer.current); };
    }, [customerSearchText, selectedCustomerId, isEditing]);

    const startEditing = async () => {
        if (!sale) return;
        const [prods, whs, custs] = await Promise.all([
            fetch('/api/products?includeInactive=1').then(r => r.json()),
            fetch('/api/warehouses').then(r => r.json()),
            fetch('/api/customers', { cache: 'no-store' }).then(r => r.json()).catch(() => []),
        ]);
        const prodList: Product[] = Array.isArray(prods) ? prods : [];
        setProducts(prodList);
        setWarehouses(whs);
        if (Array.isArray(custs)) setCustomers(custs);
        // Load current sale's customer for display
        setSelectedCustomerId(sale.customerId || '');
        if (sale.customerId && sale.customer) {
            setCustomerSearchText(`${sale.customer.name} (${sale.customer.phone || ''})`);
        } else {
            setCustomerSearchText('');
        }
        setEditNotes(sale.notes || '');
        setEditCreditDueDate(sale.creditDueDate ? new Date(sale.creditDueDate).toISOString().slice(0, 10) : '');
        // Calculate bill-level discount = total discount - sum of item discounts
        const totalDiscount = Number(sale.discount || 0);
        const itemDiscountsSum = sale.items.reduce((s, i) => s + Number(i.discount || 0), 0);
        const initialBillDisc = Math.max(0, roundMoney(totalDiscount - itemDiscountsSum));
        setEditBillDiscountMode('AMOUNT');
        setEditBillDiscountInput(initialBillDisc > 0 ? String(initialBillDisc) : '');
        setEditVatRate(Number(sale.vatRate) > 0 ? Number(sale.vatRate) : 0);

        // Build already-returned quantities per saleItemId so editing uses net remaining quantities!
        const returnedMap = new Map<string, number>();
        for (const sr of sale.saleReturns || []) {
            for (const ri of sr.items) {
                returnedMap.set(ri.saleItemId, (returnedMap.get(ri.saleItemId) || 0) + ri.quantity);
            }
        }

        setItems(
            sale.items
                .map(i => {
                    const returnedQty = returnedMap.get(i.id) || 0;
                    const netQty = Math.max(0, roundQty(i.quantity - returnedQty));
                    if (netQty <= 0) return null; // Fully returned items are preserved server-side automatically
                    const prod = prodList.find((p: Product) => p.id === i.productId);
                    const pUnits: ProductUnitInfo[] = prod?.productUnits || [];
                    let selectedUnitId = '';
                    let convRate = Number(i.conversionRate || 1);
                    if (i.unitName && pUnits.length > 0) {
                        const matchedUnit = pUnits.find(u => u.unitName === i.unitName);
                        if (matchedUnit) {
                            selectedUnitId = matchedUnit.id;
                            convRate = Number(matchedUnit.conversionRate);
                        }
                    }
                    const netPoints = i.quantity > 0 ? Math.round((netQty / i.quantity) * i.points) : 0;
                    return {
                        id: i.id,
                        returnedQty,
                        productId: i.productId,
                        warehouseId: i.warehouseId,
                        quantity: netQty,
                        unitPrice: Number(i.unitPrice),
                        points: netPoints,
                        itemDiscount: Number(i.discount || 0),
                        itemDiscountMode: 'AMOUNT' as DiscountMode,
                        itemDiscountInput: Number(i.discount || 0) > 0 ? String(Number(i.discount)) : '',
                        selectedUnitId,
                        selectedUnitName: i.unitName || prod?.unit || i.product?.unit || '',
                        conversionRate: convRate,
                        productUnits: pUnits,
                    };
                })
                .filter(Boolean) as EditItem[]
        );
        setIsEditing(true);
    };

    const updateItem = (index: number, field: string, value: string | number) => {
        setItems(prev => {
            const copy = [...prev];
            if (field === 'productId') {
                const prod = products.find(p => p.id === value);
                const pUnits = prod?.productUnits || [];
                copy[index] = {
                    ...copy[index], productId: value as string,
                    points: Math.floor((prod?.pointsPerUnit || 0) * copy[index].quantity),
                    productUnits: pUnits,
                    selectedUnitId: '',
                    selectedUnitName: prod?.unit || '',
                    conversionRate: 1,
                };
            } else if (field === 'quantity') {
                const qty = roundQty(parseFloat(String(value)) || 0);
                const prod = products.find(p => p.id === copy[index].productId);
                const convRate = copy[index].conversionRate || 1;
                copy[index] = { ...copy[index], quantity: qty, points: Math.floor((prod?.pointsPerUnit || 0) * qty * convRate) };
            } else {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                (copy[index] as any)[field] = (field === 'unitPrice' || field === 'itemDiscount') ? Number(value) || 0 : value;
            }
            return copy;
        });
    };

    const updateItemUnit = (index: number, unitId: string) => {
        setItems(prev => {
            const copy = [...prev];
            const item = copy[index];
            const prod = products.find(p => p.id === item.productId);

            if (unitId === '__default__') {
                // Reset to base unit
                copy[index] = {
                    ...item,
                    selectedUnitId: '',
                    selectedUnitName: prod?.unit || '',
                    conversionRate: 1,
                    unitPrice: Number(prod?.price || item.unitPrice),
                    points: Math.floor((prod?.pointsPerUnit || 0) * item.quantity),
                };
            } else {
                const unit = item.productUnits.find(u => u.id === unitId);
                if (unit) {
                    const convRate = Number(unit.conversionRate);
                    copy[index] = {
                        ...item,
                        selectedUnitId: unit.id,
                        selectedUnitName: unit.unitName,
                        conversionRate: convRate,
                        unitPrice: Number(unit.sellingPrice),
                        points: Math.floor((prod?.pointsPerUnit || 0) * item.quantity * convRate),
                    };
                }
            }
            return copy;
        });
    };

    const resolveEditLineDiscount = (it: EditItem): number => {
        const lineGross = Math.max(0, roundMoney(it.quantity * it.unitPrice));
        return resolveDiscountInputToFields(it.itemDiscountMode, it.itemDiscountInput, lineGross).amount;
    };

    const updateEditItemDiscount = (index: number, nextMode: DiscountMode, nextInput: string) => {
        setItems(prev => {
            const copy = [...prev];
            const cur = copy[index];
            if (!cur) return prev;
            const lineGross = Math.max(0, roundMoney(cur.quantity * cur.unitPrice));
            const { amount } = resolveDiscountInputToFields(nextMode, nextInput, lineGross);
            copy[index] = {
                ...cur,
                itemDiscountMode: nextMode,
                itemDiscountInput: nextInput,
                itemDiscount: amount,
            };
            return copy;
        });
    };

    const addItem = () => {
        if (warehouses.length === 0) return;
        setItems(prev => [...prev, {
            productId: '', warehouseId: warehouses[0].id, quantity: 1, unitPrice: 0, points: 0,
            itemDiscount: 0, itemDiscountMode: 'AMOUNT', itemDiscountInput: '',
            selectedUnitId: '', selectedUnitName: '', conversionRate: 1, productUnits: [],
        }]);
    };

    const removeItem = (index: number) => {
        setItems(prev => prev.filter((_, i) => i !== index));
    };

    const handleSave = async () => {
        if (items.length === 0) { showAlert('กรุณาเพิ่มรายการสินค้า', 'error'); return; }
        if (items.some(i => !i.productId)) { showAlert('กรุณาเลือกสินค้าทุกรายการ', 'error'); return; }
        if (!user?.userId) { showAlert('ไม่พบผู้ใช้งาน กรุณาเข้าสู่ระบบใหม่', 'error'); return; }
        const sub = roundMoney(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
        const itemDiscSum = roundMoney(items.reduce((s, i) => s + resolveEditLineDiscount(i), 0));
        const afterItemSub = Math.max(0, roundMoney(sub - itemDiscSum));
        const resolvedBillDisc = resolveDiscountInputToFields(
            editBillDiscountMode,
            editBillDiscountInput,
            afterItemSub
        ).amount;
        const totalDisc = roundMoney(itemDiscSum + resolvedBillDisc);
        if (totalDisc > sub) { showAlert(`ส่วนลดรวม (${totalDisc.toLocaleString()}) เกินยอดสินค้า (${sub.toLocaleString()})`, 'error'); return; }
        setSaving(true);
        try {
            const isCreditBill = sale?.paymentMethod === 'CREDIT' || sale?.paymentMethod === 'SPLIT' || !!sale?.creditDueDate;
            const updated = await updateSale(id, {
                customerId: selectedCustomerId || null,
                notes: editNotes || null,
                ...(isCreditBill ? { creditDueDate: editCreditDueDate || null } : {}),
                items: items.map(i => ({
                    id: i.id,
                    productId: i.productId,
                    warehouseId: i.warehouseId,
                    quantity: i.quantity,
                    unitPrice: i.unitPrice,
                    points: i.points,
                    itemDiscount: resolveEditLineDiscount(i),
                    unitName: i.selectedUnitName || undefined,
                    conversionRate: i.conversionRate || 1,
                })),
                billDiscount: resolvedBillDisc,
                vatRate: editVatRate,
                userId: user.userId,
            });
            if (updated) {
                // JSON round-trip to serialize Date/Decimal objects
                const serialized = JSON.parse(JSON.stringify(updated));
                setSale(serialized);
            }
            setIsEditing(false);
            showAlert('บันทึกการแก้ไขเรียบร้อย', 'success', 'สำเร็จ');
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally { setSaving(false); }
    };

    const handleDelete = async () => {
        setActionLoading('delete');
        try {
            await cancelSale(id, user?.userId);
            await fetchSale();
            showAlert('ยกเลิกบิลเรียบร้อย', 'success', 'สำเร็จ');
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally { setActionLoading(''); setShowDelete(false); }
    };

    // ========== Sale Return ==========
    const openReturnModal = () => {
        if (!sale) return;

        // Calculate already-returned quantities per saleItem
        const returnedMap = new Map<string, number>();
        if (sale.saleReturns) {
            for (const sr of sale.saleReturns) {
                for (const ri of sr.items) {
                    returnedMap.set(ri.saleItemId, (returnedMap.get(ri.saleItemId) || 0) + ri.quantity);
                }
            }
        }

        const items: ReturnItem[] = sale.items
            .map(item => {
                const returned = returnedMap.get(item.id) || 0;
                const maxQty = roundQty(item.quantity - returned);
                return {
                    saleItemId: item.id,
                    productId: item.productId,
                    warehouseId: item.warehouseId,
                    productName: item.product.name,
                    unit: item.unitName || item.product.unit,
                    maxQty,
                    unitPrice: Number(item.unitPrice),
                    returnQty: 0,
                };
            })
            .filter(i => i.maxQty > 0);

        if (items.length === 0) {
            showAlert('สินค้าในบิลนี้ถูกคืนครบหมดแล้ว', 'error');
            return;
        }

        setReturnItems(items);
        setReturnReason('');
        setShowReturnModal(true);
    };

    const handleReturnSubmit = async () => {
        const itemsToReturn = returnItems.filter(i => i.returnQty > 0);
        if (itemsToReturn.length === 0) { showAlert('กรุณาระบุจำนวนที่ต้องการคืน', 'error'); return; }
        if (!user?.userId) { showAlert('ไม่พบผู้ใช้งาน', 'error'); return; }

        setReturnSaving(true);
        try {
            await createSaleReturn({
                saleId: id,
                reason: returnReason || undefined,
                userId: user.userId,
                items: itemsToReturn.map(i => ({
                    saleItemId: i.saleItemId,
                    productId: i.productId,
                    warehouseId: i.warehouseId,
                    quantity: i.returnQty,
                    unitPrice: i.unitPrice,
                })),
            });
            setShowReturnModal(false);
            showAlert('คืนสินค้าเรียบร้อย', 'success', 'สำเร็จ');
            await fetchSale();
        } catch (error) {
            showAlert((error as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally { setReturnSaving(false); }
    };

    if (loading) return <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" /></div>;
    if (!sale) return <div className="text-center py-12 text-gray-400">ไม่พบข้อมูล</div>;

    const editSubtotal = roundMoney(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
    const editItemDiscountsTotal = roundMoney(items.reduce((s, i) => s + resolveEditLineDiscount(i), 0));
    const editAfterItemSubtotal = Math.max(0, roundMoney(editSubtotal - editItemDiscountsTotal));
    const editBillDiscount = resolveDiscountInputToFields(
        editBillDiscountMode,
        editBillDiscountInput,
        editAfterItemSubtotal
    ).amount;
    const editTotalDiscount = roundMoney(editItemDiscountsTotal + editBillDiscount);
    const editNetBeforeVat = Math.max(0, roundMoney(editSubtotal - editTotalDiscount));
    const editVatAmount = editVatRate > 0 ? roundMoney(editNetBeforeVat * (editVatRate / 100)) : 0;
    const viewVatRate = Number(sale.vatRate || 0);
    const viewVatAmount = Number(sale.vatAmount || 0);
    const totalAmount = isEditing
        ? roundMoney(editNetBeforeVat + editVatAmount)
        : Number(sale.totalAmount);
    const discount = Number(sale.discount || 0);
    const viewNetBeforeVat = Math.max(0, roundMoney(Number(sale.totalAmount) - viewVatAmount));
    const subtotal = roundMoney(viewNetBeforeVat + discount);
    const totalPoints = isEditing
        ? items.reduce((s, i) => s + i.points, 0)
        : sale.totalPoints;

    const formatEditAction = (action: string) => {
        switch (action) {
            case 'UPDATE': return { label: 'แก้ไขบิล', color: 'bg-blue-100 text-blue-700', icon: '✏️' };
            case 'CANCEL': return { label: 'ยกเลิกบิล', color: 'bg-red-100 text-red-700', icon: '🚫' };
            case 'RETURN': return { label: 'คืนสินค้า', color: 'bg-amber-100 text-amber-700', icon: '📦' };
            default: return { label: action, color: 'bg-gray-100 text-gray-700', icon: '📝' };
        }
    };

    return (
        <div className="max-w-4xl mx-auto animate-fade-in">
            {/* Back */}
            <button onClick={() => router.push('/sales')} className="text-sm text-gray-500 hover:text-gray-700 mb-3 flex items-center gap-1">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                กลับรายการขาย
            </button>

            {/* Header */}
            <div className="flex items-center justify-between mb-6 relative z-30">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-gray-800">{sale.saleNumber}</h1>
                    <p className="text-sm text-gray-500 mt-1">รายการขาย</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap justify-end">
                    <StatusBadge status={sale.status} className="text-sm px-3 py-1.5" />
                    {!isEditing && (
                        <>
                            <button onClick={() => window.open(`/receipt/${id}`, '_blank')}
                                className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-600 text-sm font-medium hover:bg-amber-100">
                                🧾 สลิป
                            </button>
                            <div ref={a4MenuRef} className="relative">
                                <button
                                    onClick={() => setShowA4Menu(!showA4Menu)}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-600 text-sm font-medium hover:bg-emerald-100 flex items-center gap-1.5">
                                    🖨️ พิมพ์ A4 <span className="text-[10px]">▼</span>
                                </button>
                                {showA4Menu && (
                                    <div
                                        className="absolute right-0 top-full mt-1.5 w-48 bg-white rounded-xl shadow-xl border border-gray-100 py-1.5 z-50"
                                        onMouseLeave={() => setShowA4Menu(false)}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowA4Menu(false);
                                                window.open(`/invoice/${id}?title=${encodeURIComponent('ใบส่งของ')}`, '_blank');
                                            }}
                                            className="w-full text-left px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-emerald-50 hover:text-emerald-700 flex items-center gap-2"
                                        >
                                            <span>📦</span> ใบส่งของ
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowA4Menu(false);
                                                window.open(`/invoice/${id}?title=${encodeURIComponent('ใบกำกับภาษี')}`, '_blank');
                                            }}
                                            className="w-full text-left px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2"
                                        >
                                            <span>📑</span> ใบกำกับภาษี
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowA4Menu(false);
                                                window.open(`/invoice/${id}?title=${encodeURIComponent('ใบเสร็จรับเงิน')}`, '_blank');
                                            }}
                                            className="w-full text-left px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-purple-50 hover:text-purple-700 flex items-center gap-2"
                                        >
                                            <span>🧾</span> ใบเสร็จรับเงิน
                                        </button>
                                        <div className="border-t border-gray-100 my-1" />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowA4Menu(false);
                                                window.open(`/invoice/${id}`, '_blank');
                                            }}
                                            className="w-full text-left px-3.5 py-2 text-[11px] text-gray-500 hover:bg-gray-50 flex items-center gap-2"
                                        >
                                            <span>⚙️</span> เปิดหน้าพิมพ์เพื่อเลือก
                                        </button>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                    {!isEditing && sale.status === 'APPROVED' && user?.role === 'ADMIN' && (
                        <button onClick={openReturnModal}
                            className="px-3 py-1.5 rounded-lg bg-orange-50 text-orange-600 text-sm font-medium hover:bg-orange-100">
                            📦 คืนสินค้า
                        </button>
                    )}
                    {!isEditing && sale.status !== 'CANCELLED' && user?.role === 'ADMIN' && (
                        <button onClick={startEditing} className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-600 text-sm font-medium hover:bg-blue-100">
                            ✏️ แก้ไข
                        </button>
                    )}
                </div>
            </div>

            {/* Summary */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-6 relative z-20">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div>
                        <p className="text-xs text-gray-500">ลูกค้า</p>
                        {isEditing ? (
                            <div ref={customerDropdownRef} className="relative mt-1 z-50">
                                <div className="relative">
                                    <input
                                        type="text"
                                        placeholder="🔍 พิมพ์หรือวางชื่อ/เบอร์โทร..."
                                        value={customerSearchText}
                                        onChange={e => {
                                            setCustomerSearchText(e.target.value);
                                            setSelectedCustomerId(''); // reset ID when typing/pasting
                                            setShowCustomerDropdown(true);
                                        }}
                                        onFocus={e => {
                                            setShowCustomerDropdown(true);
                                            if (selectedCustomerId) {
                                                const t = e.target;
                                                setTimeout(() => t.select(), 0);
                                            }
                                        }}
                                        className="w-full px-3 py-2 pr-7 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
                                    />
                                    {customerSearchText && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setCustomerSearchText('');
                                                setSelectedCustomerId('');
                                                setShowCustomerDropdown(true);
                                            }}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
                                            title="ล้างชื่อลูกค้า"
                                        >
                                            ✕
                                        </button>
                                    )}
                                </div>
                                {showCustomerDropdown && (
                                    <div className="absolute left-0 z-50 w-full sm:min-w-[280px] mt-1 bg-white border border-gray-200 rounded-xl shadow-2xl max-h-64 overflow-y-auto">
                                        <button type="button" 
                                            className={`w-full text-left px-3 py-2.5 text-sm hover:bg-emerald-50 transition-colors border-b border-gray-100 ${!selectedCustomerId ? 'text-emerald-700 font-medium bg-emerald-50/40' : 'text-gray-700'}`}
                                            onClick={() => {
                                                setSelectedCustomerId('');
                                                setCustomerSearchText('');
                                                setShowCustomerDropdown(false);
                                            }}
                                        >
                                            👤 ลูกค้าทั่วไป
                                        </button>
                                        {customers.length === 0 ? (
                                            <div className="px-3 py-4 text-center text-xs text-gray-400">
                                                ไม่พบลูกค้าที่ตรงกับคำค้นหา
                                            </div>
                                        ) : (
                                            customers.map(c => (
                                                <button key={c.id} type="button" 
                                                    className={`w-full text-left px-3 py-2.5 text-sm hover:bg-emerald-50 transition-colors border-b border-gray-50 last:border-0 ${selectedCustomerId === c.id ? 'bg-emerald-50 text-emerald-700 font-medium' : 'text-gray-700'}`}
                                                    onClick={() => {
                                                        setSelectedCustomerId(c.id);
                                                        setCustomerSearchText(`${c.name}${c.phone ? ` (${c.phone})` : ''}`);
                                                        setShowCustomerDropdown(false);
                                                    }}
                                                >
                                                    <span className="font-medium">{c.name}</span>
                                                    {c.phone && <span className="text-xs text-gray-400 ml-1.5">({c.phone})</span>}
                                                </button>
                                            ))
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <p className="text-sm font-medium text-gray-800">{sale.customer?.name || 'ลูกค้าทั่วไป'}</p>
                        )}
                    </div>
                    <div>
                        <p className="text-xs text-gray-500">มูลค่ารวม</p>
                        <p className="text-sm font-semibold text-gray-800">{formatCurrency(totalAmount)}</p>
                        {discount > 0 && (
                            <p className="text-xs text-red-500 mt-0.5">ส่วนลด: -{formatCurrency(discount)}</p>
                        )}
                    </div>
                    <div>
                        <p className="text-xs text-gray-500">แต้มสะสม</p>
                        <p className="text-sm font-semibold text-emerald-600">+{totalPoints}</p>
                    </div>
                    <div>
                        <p className="text-xs text-gray-500">วันที่สร้าง</p>
                        <p className="text-sm text-gray-800">{formatDateTime(sale.createdAt)}</p>
                    </div>
                </div>
                {isEditing && (sale.paymentMethod === 'CREDIT' || sale.paymentMethod === 'SPLIT' || !!sale.creditDueDate) && (
                    <div className="mt-4 pt-4 border-t border-gray-100">
                        <label className="text-xs font-semibold text-orange-600 block mb-1.5">📅 กำหนดชำระเครดิต (เลื่อนวันครบกำหนด)</label>
                        <input
                            type="date"
                            value={editCreditDueDate}
                            onChange={e => setEditCreditDueDate(e.target.value)}
                            className="px-3 py-2 rounded-lg border border-orange-200 bg-orange-50/40 text-sm font-medium text-gray-800 focus:ring-2 focus:ring-orange-400 outline-none"
                        />
                    </div>
                )}
            </div>

            {/* Items */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 mb-6 relative z-10">
                <div className="px-4 sm:px-6 py-4 border-b border-gray-100 flex items-center justify-between rounded-t-xl">
                    <h2 className="font-semibold text-gray-800">รายการสินค้า ({isEditing ? items.length : sale.items.length} รายการ)</h2>
                    {isEditing && (
                        <button onClick={addItem} className="text-xs text-emerald-600 font-medium hover:underline">+ เพิ่มรายการ</button>
                    )}
                </div>

                {isEditing ? (
                    <div className="divide-y divide-gray-50">
                        {items.map((item, idx) => (
                            <div key={idx} className="p-4 space-y-3">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-medium text-gray-400">#{idx + 1}</span>
                                        {(item.returnedQty || 0) > 0 && (
                                            <span className="text-[11px] px-2 py-0.5 rounded bg-orange-50 text-orange-600 border border-orange-200 font-medium">
                                                คืนแล้ว {item.returnedQty} (กำลังแก้ไขยอดคงเหลือ)
                                            </span>
                                        )}
                                    </div>
                                    <button onClick={() => removeItem(idx)} className="text-xs text-red-500 hover:underline">ลบ</button>
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="col-span-2 sm:col-span-1">
                                        <label className="text-xs text-gray-500 mb-1 block">สินค้า</label>
                                        <SaleItemProductPicker
                                            products={products}
                                            value={item.productId}
                                            onChange={pid => updateItem(idx, 'productId', pid)}
                                        />
                                    </div>
                                    <div className="col-span-2 sm:col-span-1">
                                        <label className="text-xs text-gray-500 mb-1 block">คลัง</label>
                                        <select value={item.warehouseId} onChange={e => updateItem(idx, 'warehouseId', e.target.value)}
                                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none">
                                            {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                                        </select>
                                    </div>
                                    {item.productUnits && item.productUnits.length > 0 && (
                                        <div>
                                            <label className="text-xs text-gray-500 mb-1 block">หน่วยขาย</label>
                                            <select value={item.selectedUnitId || '__default__'} onChange={e => updateItemUnit(idx, e.target.value)}
                                                className="w-full px-3 py-2 rounded-lg border border-emerald-300 bg-emerald-50 text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none">
                                                <option value="__default__">
                                                    {products.find(p => p.id === item.productId)?.unit || ''} (ปกติ)
                                                </option>
                                                {item.productUnits.map(u => (
                                                    <option key={u.id} value={u.id}>
                                                        {u.unitName} (×{Number(u.conversionRate)})
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    )}
                                    <div>
                                        <label className="text-xs text-gray-500 mb-1 block">จำนวน</label>
                                        <input type="number" min={0.0001} step="any" value={item.quantity}
                                            onFocus={e => e.target.select()}
                                            onChange={e => updateItem(idx, 'quantity', e.target.value)}
                                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none" />
                                    </div>
                                    <div>
                                        <label className="text-xs text-gray-500 mb-1 block">ราคา/หน่วย</label>
                                        <input type="number" min={0} step="0.01" value={item.unitPrice} onChange={e => updateItem(idx, 'unitPrice', e.target.value)}
                                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none" />
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 mt-1">
                                    <label className="text-xs text-gray-500 shrink-0">ส่วนลด:</label>
                                    <PosDiscountInput
                                        size="sm"
                                        mode={item.itemDiscountMode}
                                        value={item.itemDiscountInput}
                                        baseAmount={item.quantity * item.unitPrice}
                                        onModeChange={m => updateEditItemDiscount(idx, m, item.itemDiscountInput)}
                                        onValueChange={v => updateEditItemDiscount(idx, item.itemDiscountMode, v)}
                                    />
                                </div>
                                <div className="flex justify-between text-xs text-gray-500">
                                    <span>
                                        รวม: {formatCurrency(Math.max(0, roundMoney(item.quantity * item.unitPrice - resolveEditLineDiscount(item))))}
                                        {resolveEditLineDiscount(item) > 0 && (
                                            <span className="text-red-500 ml-1">(-{formatCurrency(resolveEditLineDiscount(item))})</span>
                                        )}
                                    </span>
                                    <span>แต้ม: +{item.points}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <>
                        <table className="w-full">
                            <thead>
                                <tr className="bg-gray-50 border-b border-gray-100">
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">#</th>
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">สินค้า</th>
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">คลัง</th>
                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">จำนวน</th>
                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">ราคา/หน่วย</th>
                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">รวม</th>
                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">แต้ม</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {sale.items.map((item, idx) => {
                                    // Calculate how many of this item have been returned
                                    const returnedQty = roundQty((sale.saleReturns || []).reduce((sum, sr) =>
                                        sum + sr.items.filter(ri => ri.saleItemId === item.id).reduce((s, ri) => s + ri.quantity, 0), 0));
                                    const remainingQty = roundQty(item.quantity - returnedQty);
                                    const isFullyReturned = remainingQty <= 0;
                                    const isPartiallyReturned = returnedQty > 0 && remainingQty > 0;
                                    return (
                                        <tr key={item.id} className={`hover:bg-gray-50 ${isFullyReturned ? 'opacity-50 bg-gray-50' : ''}`}>
                                            <td className="px-4 py-3 text-sm text-gray-500">{idx + 1}</td>
                                            <td className="px-4 py-3">
                                                <p className={`text-sm font-medium ${isFullyReturned ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{item.product.name}</p>
                                                <p className="text-xs text-gray-400">{item.product.code}</p>
                                                {returnedQty > 0 && (
                                                    <span className="inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded bg-red-50 text-red-500 border border-red-100">
                                                        คืนแล้ว {returnedQty}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-sm text-gray-600">{item.warehouse.name}</td>
                                            <td className="px-4 py-3 text-right">
                                                <p className={`text-sm font-semibold ${isFullyReturned ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                                                    {isPartiallyReturned ? remainingQty : item.quantity}
                                                </p>
                                                <p className="text-xs text-gray-400">
                                                    {item.unitName || item.product.unit}
                                                    {item.unitName && item.unitName !== item.product.unit && (() => {
                                                        const pu = item.product.productUnits?.find(u => u.unitName === item.unitName);
                                                        return pu ? ` (×${Number(pu.conversionRate)})` : '';
                                                    })()}
                                                </p>
                                            </td>
                                            <td className="px-4 py-3 text-sm text-gray-800 text-right">{formatCurrency(Number(item.unitPrice))}</td>
                                            <td className="px-4 py-3 text-sm font-semibold text-right">
                                                {isFullyReturned ? (
                                                    <span className="text-gray-400 line-through">{formatCurrency(Number(item.totalPrice))}</span>
                                                ) : isPartiallyReturned ? (
                                                    <span className="text-gray-800">{formatCurrency(remainingQty * Number(item.unitPrice))}</span>
                                                ) : (
                                                    <span className="text-gray-800">{formatCurrency(Number(item.totalPrice))}</span>
                                                )}
                                                {Number(item.discount || 0) > 0 && (
                                                    <div className="text-xs text-red-500 font-normal">-{formatCurrency(Number(item.discount))}</div>
                                                )}
                                            </td>
                                            <td className={`px-4 py-3 text-sm text-right ${isFullyReturned ? 'text-gray-400' : 'text-emerald-600'}`}>+{isFullyReturned ? 0 : isPartiallyReturned ? Math.round(item.points * remainingQty / item.quantity) : item.points}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                            <tfoot>
                                {(discount > 0 || viewVatAmount > 0) && (<>
                                    <tr className="border-t border-gray-200">
                                        <td colSpan={5} className="px-4 py-2 text-right text-sm text-gray-600">ยอดรวมสินค้า</td>
                                        <td className="px-4 py-2 text-right text-sm text-gray-600">{formatCurrency(subtotal)}</td>
                                        <td></td>
                                    </tr>
                                    {discount > 0 && (
                                        <tr>
                                            <td colSpan={5} className="px-4 py-2 text-right text-sm text-red-500 font-medium">ส่วนลด</td>
                                            <td className="px-4 py-2 text-right text-sm text-red-500 font-medium">-{formatCurrency(discount)}</td>
                                            <td></td>
                                        </tr>
                                    )}
                                    {viewVatAmount > 0 && (
                                        <>
                                            {discount > 0 && (
                                                <tr>
                                                    <td colSpan={5} className="px-4 py-2 text-right text-sm text-gray-600">ยอดก่อน VAT</td>
                                                    <td className="px-4 py-2 text-right text-sm text-gray-600">{formatCurrency(viewNetBeforeVat)}</td>
                                                    <td></td>
                                                </tr>
                                            )}
                                            <tr>
                                                <td colSpan={5} className="px-4 py-2 text-right text-sm text-indigo-600 font-medium">ภาษีมูลค่าเพิ่ม (VAT {viewVatRate || 7}%)</td>
                                                <td className="px-4 py-2 text-right text-sm text-indigo-600 font-medium">+{formatCurrency(viewVatAmount)}</td>
                                                <td></td>
                                            </tr>
                                        </>
                                    )}
                                </>)}
                                <tr className="border-t-2 border-gray-200">
                                    <td colSpan={5} className="px-4 py-3 text-right text-sm font-semibold text-gray-800">รวมทั้งสิ้น</td>
                                    <td className="px-4 py-3 text-right text-lg font-bold text-emerald-600">{formatCurrency(totalAmount)}</td>
                                    <td className="px-4 py-3 text-right text-sm font-bold text-emerald-600">+{totalPoints}</td>
                                </tr>
                            </tfoot>
                        </table>
                    </>
                )}
            </div>

            {/* Notes display (view mode) */}
            {!isEditing && sale.notes && (
                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 mb-6">
                    <p className="text-xs text-gray-500 mb-1">📝 หมายเหตุ</p>
                    <p className="text-sm text-gray-700 whitespace-pre-wrap">{sale.notes}</p>
                </div>
            )}

            {/* ========== Payment Details ========== */}
            {!isEditing && sale.paymentMethod && (() => {
                const paymentMethodLabels: Record<string, string> = {
                    'CASH': '💵 เงินสด', 'TRANSFER': '🏦 โอน', 'CHEQUE': '📑 เช็ค', 'CREDIT': '📋 เครดิต',
                    'SPLIT': '🔀 จ่ายหลายช่องทาง', 'CREDIT_CARD': '💳 บัตรเครดิต',
                };
                const payments = (sale.payments && Array.isArray(sale.payments) ? sale.payments : []) as { method: string; amount: number; bankAccountId?: string | null; chequeNo?: string }[];
                const hasCredit = sale.paymentMethod === 'CREDIT' || sale.paymentMethod === 'SPLIT';
                const totalInterest = (sale.debtInterests || []).reduce((s, di) => s + Number(di.amount), 0);
                const grandTotal = Number(sale.totalAmount) + totalInterest;

                // Initial non-credit paid
                let initialPaid = 0;
                for (const p of payments) {
                    if (p.method !== 'CREDIT') initialPaid += Number(p.amount);
                }
                // Subsequent debt payments
                const debtPaid = (sale.debtPayments || [])
                    .filter(dp => dp.method !== 'CREDIT')
                    .reduce((s, dp) => s + Number(dp.amount), 0);
                const totalPaid = initialPaid + debtPaid;
                const remaining = Math.max(0, grandTotal - totalPaid);
                const paidPercent = grandTotal > 0 ? Math.min(100, (totalPaid / grandTotal) * 100) : 0;

                return (
                    <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-6">
                        <h2 className="font-semibold text-gray-800 mb-4 flex items-center gap-2">
                            💳 ข้อมูลการชำระเงิน
                        </h2>

                        {/* Payment Method + Breakdown */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                            <div>
                                <p className="text-xs text-gray-500">ช่องทางชำระ</p>
                                <p className="text-sm font-medium text-gray-800 mt-0.5">
                                    {paymentMethodLabels[sale.paymentMethod] || sale.paymentMethod}
                                </p>
                            </div>
                            {hasCredit && sale.creditDueDate && (
                                <div>
                                    <p className="text-xs text-gray-500">กำหนดชำระ</p>
                                    <p className={`text-sm font-medium mt-0.5 ${new Date(sale.creditDueDate) < new Date() && remaining > 0 ? 'text-red-600' : 'text-gray-800'}`}>
                                        {new Date(sale.creditDueDate).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}
                                        {new Date(sale.creditDueDate) < new Date() && remaining > 0 && <span className="ml-1">⚠️</span>}
                                    </p>
                                </div>
                            )}
                            <div>
                                <p className="text-xs text-gray-500">จ่ายแล้ว</p>
                                <p className="text-sm font-semibold text-emerald-600 mt-0.5">{formatCurrency(totalPaid)}</p>
                            </div>
                            {hasCredit && (
                                <div>
                                    <p className="text-xs text-gray-500">ค้างจ่าย</p>
                                    <p className={`text-sm font-semibold mt-0.5 ${remaining > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                                        {remaining > 0 ? formatCurrency(remaining) : '✅ ชำระครบแล้ว'}
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* Progress bar for credit/split */}
                        {hasCredit && remaining > 0 && (
                            <div className="mb-4">
                                <div className="flex justify-between text-xs text-gray-500 mb-1">
                                    <span>ความคืบหน้าการชำระ</span>
                                    <span>{paidPercent.toFixed(0)}%</span>
                                </div>
                                <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
                                    <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500 transition-all" style={{ width: `${paidPercent}%` }} />
                                </div>
                            </div>
                        )}

                        {/* Payment split details */}
                        {payments.length > 0 && (
                            <div className="border-t border-gray-100 pt-3 mb-3">
                                <p className="text-xs font-medium text-gray-500 mb-2">รายละเอียดการชำระ (ตอนขาย)</p>
                                <div className="space-y-1.5">
                                    {payments.map((p, i) => {
                                        const bank = p.bankAccountId ? bankAccounts.find((a: any) => a.id === p.bankAccountId) : null;
                                        return (
                                            <div key={i} className="flex justify-between items-center text-sm">
                                                <span className="text-gray-600">
                                                    {paymentMethodLabels[p.method] || p.method}
                                                    {bank && <span className="text-xs text-gray-400 ml-1.5">({bank.bankName} - {bank.accountNumber})</span>}
                                                    {p.chequeNo && <span className="text-xs text-purple-600 ml-1.5 font-normal">(เลขที่: {p.chequeNo})</span>}
                                                </span>
                                                <span className={`font-medium ${p.method === 'CREDIT' ? 'text-orange-600' : 'text-gray-800'}`}>
                                                    {formatCurrency(Number(p.amount))}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Debt payments history */}
                        {sale.debtPayments && sale.debtPayments.length > 0 && (
                            <div className="border-t border-gray-100 pt-3">
                                <p className="text-xs font-medium text-gray-500 mb-2">ประวัติชำระหนี้</p>
                                <div className="space-y-2">
                                    {sale.debtPayments.map(dp => {
                                        const bank = dp.bankAccountId ? bankAccounts.find((a: any) => a.id === dp.bankAccountId) : null;
                                        const isPostpone = dp.method === 'CREDIT';
                                        return (
                                            <div key={dp.id} className={`flex justify-between items-center text-sm rounded-lg px-3 py-2 ${isPostpone ? 'bg-amber-50' : 'bg-emerald-50'}`}>
                                                <div>
                                                    <span className="text-gray-700 font-medium">
                                                        {isPostpone ? '📅 เลื่อนกำหนดชำระ' : (paymentMethodLabels[dp.method] || dp.method)}
                                                        {bank && <span className="text-xs text-gray-500 ml-1.5">({bank.bankName} - {bank.accountNumber})</span>}
                                                    </span>
                                                    <span className="text-xs text-gray-400 ml-2">
                                                        {dp.paidAt ? formatDateTime(dp.paidAt) : '-'}
                                                    </span>
                                                    {dp.note && <span className="text-xs text-gray-500 ml-2">({dp.note})</span>}
                                                </div>
                                                {isPostpone ? (
                                                    <span className="text-xs font-semibold text-amber-700">
                                                        {dp.dueDate ? `กำหนดใหม่: ${new Date(dp.dueDate).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'เลื่อนกำหนด'}
                                                    </span>
                                                ) : (
                                                    <span className="font-semibold text-emerald-600">+{formatCurrency(Number(dp.amount))}</span>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Interest */}
                        {totalInterest > 0 && (
                            <div className="border-t border-gray-100 pt-3 mt-3">
                                <div className="flex justify-between items-center text-sm">
                                    <span className="text-gray-600">ดอกเบี้ยสะสม</span>
                                    <span className="font-medium text-red-600">{formatCurrency(totalInterest)}</span>
                                </div>
                            </div>
                        )}
                    </div>
                );
            })()}

            {/* Notes (edit mode) */}
            {isEditing && (
                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 mb-6">
                    <label className="text-sm font-semibold text-gray-700 mb-2 block">📝 หมายเหตุ</label>
                    <textarea
                        value={editNotes}
                        onChange={e => setEditNotes(e.target.value)}
                        rows={3}
                        placeholder="หมายเหตุสำหรับบิลนี้..."
                        className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                    />
                </div>
            )}

            {/* Edit Totals + Actions */}
            {isEditing && (
                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 mb-6">
                    {/* Bill-level discount */}
                    <div className="flex items-center justify-between gap-3 mb-3 pb-3 border-b border-gray-100">
                        <label className="text-sm text-gray-600 shrink-0">🏷️ ส่วนลดทั้งบิล</label>
                        <PosDiscountInput
                            size="md"
                            mode={editBillDiscountMode}
                            value={editBillDiscountInput}
                            baseAmount={editAfterItemSubtotal}
                            onModeChange={setEditBillDiscountMode}
                            onValueChange={setEditBillDiscountInput}
                            placeholder={editBillDiscountMode === 'PERCENT' ? '0%' : '0.00'}
                        />
                    </div>

                    {/* VAT Selector */}
                    <div className="flex items-center justify-between gap-3 mb-3 pb-3 border-b border-gray-100">
                        <label className="text-sm text-indigo-700 font-medium shrink-0">🧾 ภาษีมูลค่าเพิ่ม (VAT)</label>
                        <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                            {[
                                { rate: 0, label: '0% (ไม่มี VAT)' },
                                { rate: 7, label: 'VAT 7%' },
                            ].map((opt) => {
                                const active = editVatRate === opt.rate;
                                return (
                                    <button
                                        key={opt.rate}
                                        type="button"
                                        onClick={() => setEditVatRate(opt.rate)}
                                        className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                                            active
                                                ? opt.rate > 0
                                                    ? 'bg-indigo-600 text-white shadow-xs'
                                                    : 'bg-gray-800 text-white shadow-xs'
                                                : 'text-gray-500 hover:text-gray-700'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Totals breakdown */}
                    <div className="space-y-1 mb-4">
                        <div className="flex justify-between text-sm text-gray-600">
                            <span>ยอดรวมสินค้า</span>
                            <span>{formatCurrency(editSubtotal)}</span>
                        </div>
                        {editItemDiscountsTotal > 0 && (
                            <div className="flex justify-between text-sm text-red-500">
                                <span>ส่วนลดรายสินค้า</span>
                                <span>-{formatCurrency(editItemDiscountsTotal)}</span>
                            </div>
                        )}
                        {editBillDiscount > 0 && (
                            <div className="flex justify-between text-sm text-red-500">
                                <span>ส่วนลดทั้งบิล</span>
                                <span>-{formatCurrency(editBillDiscount)}</span>
                            </div>
                        )}
                        {editVatAmount > 0 && (
                            <>
                                <div className="flex justify-between text-sm text-gray-600">
                                    <span>มูลค่าหลังส่วนลด (ก่อน VAT)</span>
                                    <span>{formatCurrency(editNetBeforeVat)}</span>
                                </div>
                                <div className="flex justify-between text-sm text-indigo-600 font-medium">
                                    <span>ภาษีมูลค่าเพิ่ม (VAT {editVatRate}%)</span>
                                    <span>+{formatCurrency(editVatAmount)}</span>
                                </div>
                            </>
                        )}
                        <div className="flex justify-between font-bold text-lg pt-2 border-t border-gray-200">
                            <span className="text-gray-800">รวมทั้งสิ้น</span>
                            <span className="text-emerald-600">{formatCurrency(totalAmount)}</span>
                        </div>
                        <div className="text-xs text-gray-500 text-right">แต้ม: +{totalPoints}</div>
                    </div>

                    <div className="flex gap-3">
                        <button onClick={() => setIsEditing(false)} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-medium hover:bg-gray-50">
                            ยกเลิก
                        </button>
                        <button onClick={handleSave} disabled={saving}
                            className="flex-1 py-2.5 rounded-xl bg-blue-500 text-white text-sm font-medium hover:bg-blue-600 shadow-md shadow-blue-200 disabled:opacity-50">
                            {saving ? '💾 กำลังบันทึก...' : '💾 บันทึกการแก้ไข'}
                        </button>
                    </div>
                </div>
            )}

            {/* ========== Sale Returns History ========== */}
            {!isEditing && sale.saleReturns && sale.saleReturns.length > 0 && (
                <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden mb-6">
                    <div className="px-4 sm:px-6 py-4 border-b border-gray-100">
                        <h2 className="font-semibold text-gray-800">📦 ประวัติคืนสินค้า ({sale.saleReturns.length} ครั้ง)</h2>
                    </div>
                    <div className="divide-y divide-gray-50">
                        {sale.saleReturns.map(sr => (
                            <div key={sr.id} className="p-4">
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-2">
                                        <span className="text-sm font-semibold text-orange-600">{sr.returnNumber}</span>
                                        <span className="text-xs text-gray-400">{formatDateTime(sr.createdAt)}</span>
                                    </div>
                                    <span className="text-sm font-semibold text-orange-600">{formatCurrency(Number(sr.totalAmount))}</span>
                                </div>
                                {sr.reason && <p className="text-xs text-gray-500 mb-2">เหตุผล: {sr.reason}</p>}
                                <div className="space-y-1">
                                    {sr.items.map(ri => (
                                        <div key={ri.id} className="flex justify-between text-xs text-gray-600">
                                            <span>{ri.product.name} ({ri.product.code})</span>
                                            <span>คืน {ri.quantity} {ri.product.unit} × {formatCurrency(Number(ri.unitPrice))}</span>
                                        </div>
                                    ))}
                                </div>
                                <p className="text-xs text-gray-400 mt-1">โดย {sr.createdBy.name}</p>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* ========== Edit History ========== */}
            {!isEditing && sale.saleEditLogs && sale.saleEditLogs.length > 0 && (
                <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden mb-6">
                    <div className="px-4 sm:px-6 py-4 border-b border-gray-100">
                        <h2 className="font-semibold text-gray-800">📋 ประวัติการเปลี่ยนแปลง ({sale.saleEditLogs.length} รายการ)</h2>
                    </div>
                    <div className="divide-y divide-gray-50">
                        {sale.saleEditLogs.map(log => {
                            const actionInfo = formatEditAction(log.action);
                            return (
                                <div key={log.id} className="p-4">
                                    <div className="flex items-center justify-between mb-1">
                                        <div className="flex items-center gap-2">
                                            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${actionInfo.color}`}>
                                                {actionInfo.icon} {actionInfo.label}
                                            </span>
                                            <span className="text-xs text-gray-400">{log.user.name}</span>
                                        </div>
                                        <span className="text-xs text-gray-400">{formatDateTime(log.createdAt)}</span>
                                    </div>
                                    {log.action === 'UPDATE' && log.changes && (
                                        <div className="mt-2 text-xs text-gray-500 space-y-0.5">
                                            {log.changes.totalAmount && (
                                                <p>ยอดรวม: {formatCurrency(log.changes.totalAmount.old)} → {formatCurrency(log.changes.totalAmount.new)}</p>
                                            )}
                                            {log.changes.discount && (
                                                <p>ส่วนลด: {formatCurrency(log.changes.discount.old)} → {formatCurrency(log.changes.discount.new)}</p>
                                            )}
                                            {log.changes.creditDueDate && (
                                                <p>กำหนดชำระ: {log.changes.creditDueDate.old || '-'} → {log.changes.creditDueDate.new || '-'}</p>
                                            )}
                                        </div>
                                    )}
                                    {log.action === 'RETURN' && log.changes && (
                                        <div className="mt-2 text-xs text-gray-500">
                                            <p>ใบคืน: {log.changes.returnNumber} | ยอดคืน: {formatCurrency(log.changes.totalAmount)}</p>
                                        </div>
                                    )}
                                    {log.action === 'CANCEL' && (
                                        <div className="mt-2 text-xs text-gray-500">
                                            <p>ยกเลิกจากสถานะ: {log.changes?.previousStatus || '-'}</p>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Cancel button — hide if already cancelled */}
            {sale.status !== 'CANCELLED' && user?.role === 'ADMIN' && (
                <div className="mt-4">
                    <button onClick={() => setShowDelete(true)} disabled={actionLoading !== ''}
                        className="w-full py-2.5 rounded-xl border border-gray-200 text-gray-500 font-medium text-sm hover:bg-gray-50 hover:text-red-500 hover:border-red-200 disabled:opacity-50 transition-colors">
                        {actionLoading === 'delete' ? 'กำลังยกเลิก...' : '🚫 ยกเลิกบิล'}
                    </button>
                </div>
            )}

            {/* ========== Return Modal ========== */}
            {showReturnModal && (
                <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
                        <div className="p-6 border-b border-gray-100">
                            <h3 className="text-lg font-bold text-gray-800">📦 คืนสินค้า</h3>
                            <p className="text-sm text-gray-500 mt-1">เลือกสินค้าที่ต้องการคืนและระบุจำนวน</p>
                        </div>
                        <div className="p-6 space-y-4">
                            {returnItems.map((item, idx) => (
                                <div key={item.saleItemId} className="flex items-center gap-3 p-3 rounded-lg bg-gray-50">
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-medium text-gray-800 truncate">{item.productName}</p>
                                        <p className="text-xs text-gray-400">คืนได้สูงสุด {item.maxQty} {item.unit} | ราคา {formatCurrency(item.unitPrice)}/{item.unit}</p>
                                    </div>
                                    <input
                                        type="number"
                                        min={0}
                                        max={item.maxQty}
                                        step="any"
                                        value={item.returnQty || ''}
                                        onChange={e => {
                                            const val = roundQty(Math.min(parseFloat(e.target.value) || 0, item.maxQty));
                                            setReturnItems(prev => {
                                                const copy = [...prev];
                                                copy[idx] = { ...copy[idx], returnQty: val };
                                                return copy;
                                            });
                                        }}
                                        placeholder="0"
                                        className="w-24 px-2 py-2 rounded-lg border border-gray-200 text-sm text-center focus:ring-2 focus:ring-orange-400 outline-none"
                                    />
                                </div>
                            ))}

                            <div>
                                <label className="text-sm text-gray-600 mb-1 block">เหตุผลการคืน (ไม่บังคับ)</label>
                                <textarea
                                    value={returnReason}
                                    onChange={e => setReturnReason(e.target.value)}
                                    rows={2}
                                    placeholder="เช่น สินค้าชำรุด, สั่งผิด..."
                                    className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-orange-400 resize-none"
                                />
                            </div>

                            {/* Return total */}
                            {returnItems.some(i => i.returnQty > 0) && (
                                <div className="flex justify-between items-center p-3 rounded-lg bg-orange-50 border border-orange-100">
                                    <span className="text-sm font-medium text-orange-700">ยอดคืนรวม</span>
                                    <span className="text-lg font-bold text-orange-600">
                                        {formatCurrency(returnItems.reduce((s, i) => s + i.returnQty * i.unitPrice, 0))}
                                    </span>
                                </div>
                            )}
                        </div>
                        <div className="p-6 border-t border-gray-100 flex gap-3">
                            <button onClick={() => setShowReturnModal(false)}
                                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-medium hover:bg-gray-50">
                                ยกเลิก
                            </button>
                            <button onClick={handleReturnSubmit} disabled={returnSaving || !returnItems.some(i => i.returnQty > 0)}
                                className="flex-1 py-2.5 rounded-xl bg-orange-500 text-white text-sm font-medium hover:bg-orange-600 shadow-md shadow-orange-200 disabled:opacity-50">
                                {returnSaving ? '⏳ กำลังบันทึก...' : '📦 ยืนยันคืนสินค้า'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modals */}
            <ConfirmModal isOpen={showDelete} onClose={() => setShowDelete(false)} onConfirm={handleDelete}
                title="ยืนยันยกเลิกบิล" message={`ต้องการยกเลิกบิล ${sale.saleNumber} ใช่หรือไม่? ${sale.status === 'APPROVED' ? 'Stock จะถูกคืนกลับ' : ''}`}
                confirmText="ยกเลิกบิล" variant="danger" loading={actionLoading === 'delete'} />
            <AlertModal open={alertModal.open} onClose={() => setAlertModal(prev => ({ ...prev, open: false }))}
                message={alertModal.message} type={alertModal.type} title={alertModal.title} />
        </div>
    );
}
