'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { formatCurrency, formatDate } from '@/lib/utils';
import { getSalesOverview, getSalesDetail, getTopProducts, getCustomerReport } from '@/app/actions/reports';
import { getInventoryReport, getStockDetailReport, getCashFlowReport, getArProductDetails, getPnLReport, getPnLDetail, getSaleReturnReport } from '@/app/actions/reports';
import { getStockWithdrawals } from '@/app/actions/stock-withdrawals';
import SalesOverviewSection from '@/components/reports/SalesOverviewSection';
import TransfersReportSection from '@/components/reports/transfers/TransfersReportSection';
import StatusBadge from '@/components/StatusBadge';
import * as XLSX from 'xlsx';

// ==================== EXCEL EXPORT UTIL ====================
function exportToExcel(data: Record<string, unknown>[], filename: string) {
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    XLSX.writeFile(wb, `${filename}.xlsx`);
}

// ==================== PERIOD FILTER COMPONENT ====================
function computePresetRange(preset: 'today' | 'week' | 'month' | 'year'): { from: string; to: string } {
    const now = new Date();
    const from = new Date(now);
    const to = new Date(now);
    switch (preset) {
        case 'today': break;
        case 'week': from.setDate(now.getDate() - 7); break;
        case 'month': from.setDate(1); break;
        case 'year': from.setMonth(0, 1); break;
    }
    return {
        from: from.toISOString().split('T')[0],
        to: to.toISOString().split('T')[0],
    };
}

function PeriodFilter({ dateFrom, dateTo, onChange }: { dateFrom: string; dateTo: string; onChange: (from: string, to: string) => void }) {
    const resolveActivePreset = (): string | null => {
        if (!dateFrom && !dateTo) return 'all';
        for (const key of ['today', 'week', 'month', 'year'] as const) {
            const r = computePresetRange(key);
            if (r.from === dateFrom && r.to === dateTo) return key;
        }
        return null;
    };

    const activePreset = resolveActivePreset();

    const setPreset = (preset: 'today' | 'week' | 'month' | 'year' | 'all') => {
        if (preset === 'all') {
            onChange('', '');
            return;
        }
        const range = computePresetRange(preset);
        onChange(range.from, range.to);
    };
    return (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-gray-500 mr-1">📅 ช่วงเวลา:</span>
                {(
                    [
                        { key: 'today', label: 'วันนี้' },
                        { key: 'week', label: '7 วัน' },
                        { key: 'month', label: 'เดือนนี้' },
                        { key: 'year', label: 'ปีนี้' },
                        { key: 'all', label: 'ทั้งหมด' },
                    ] as const
                ).map(p => {
                    const isActive = activePreset === p.key;
                    return (
                        <button key={p.key} onClick={() => setPreset(p.key)}
                            className={`px-3 py-1 rounded-full text-xs font-medium border transition-all ${
                                isActive
                                    ? 'border-emerald-500 bg-emerald-500 text-white shadow-xs'
                                    : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                            }`}
                        >{p.label}</button>
                    );
                })}
                <div className="flex items-center gap-1 ml-auto">
                    <input type="date" value={dateFrom} onChange={e => onChange(e.target.value, dateTo)}
                        className="px-2 py-1 border border-gray-200 rounded-lg text-xs" />
                    <span className="text-gray-400 text-xs">ถึง</span>
                    <input type="date" value={dateTo} onChange={e => onChange(dateFrom, e.target.value)}
                        className="px-2 py-1 border border-gray-200 rounded-lg text-xs" />
                </div>
            </div>
        </div>
    );
}

// ==================== SHARED COMPONENTS ====================
function LoadingSpinner() {
    return <div className="flex justify-center py-12"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500" /></div>;
}
function ExportButton({ onClick, label = 'Export' }: { onClick: () => void; label?: string }) {
    return <button onClick={onClick} className="px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 text-gray-500 hover:bg-gray-50 transition-all">📥 {label}</button>;
}
function Row({ label, value, color, bold, sub }: { label: string; value: string; color?: string; bold?: boolean; sub?: string }) {
    return (
        <div className="flex justify-between items-center py-1.5">
            <span className={`text-sm ${bold ? 'font-bold' : ''} text-gray-600`}>{label}</span>
            <div className="text-right">
                <span className={`text-sm ${bold ? 'font-bold' : 'font-medium'} ${color || 'text-gray-800'}`}>{value}</span>
                {sub && <p className="text-xs text-gray-400">{sub}</p>}
            </div>
        </div>
    );
}
function AgingCard({ label, amount, bg, color }: { label: string; amount: number; bg: string; color: string }) {
    return (
        <div className={`${bg} rounded-lg p-3 text-center`}>
            <p className="text-xs text-gray-500">{label}</p>
            <p className={`text-sm font-bold ${color}`}>{formatCurrency(amount)}</p>
        </div>
    );
}
function DrillDownModal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
    if (!open) return null;
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-xl max-w-3xl w-full max-h-[85vh] overflow-auto p-6 m-4" onClick={e => e.stopPropagation()}>
                <div className="flex justify-between items-center mb-4">
                    <h2 className="text-lg font-bold text-gray-800">{title}</h2>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl">✕</button>
                </div>
                {children}
            </div>
        </div>
    );
}

// ==================== PAGINATION ====================
const PAGE_SIZE = 10;
function Pagination({ page, totalPages, onPageChange }: { page: number; totalPages: number; onPageChange: (p: number) => void }) {
    if (totalPages <= 1) return null;
    // Generate page numbers with ellipsis for large page counts
    const getPages = () => {
        const pages: (number | string)[] = [];
        const maxVisible = 10;
        if (totalPages <= maxVisible) {
            for (let i = 1; i <= totalPages; i++) pages.push(i);
        } else {
            const half = Math.floor((maxVisible - 2) / 2);
            const start = Math.max(2, page - half);
            const end = Math.min(totalPages - 1, start + maxVisible - 3);
            const adjustedStart = Math.max(2, end - maxVisible + 3);
            pages.push(1);
            if (adjustedStart > 2) pages.push('...');
            for (let i = adjustedStart; i <= end; i++) pages.push(i);
            if (end < totalPages - 1) pages.push('...');
            pages.push(totalPages);
        }
        return pages;
    };
    return (
        <div className="flex items-center justify-center gap-1 pt-3 flex-wrap">
            <button onClick={() => onPageChange(page - 1)} disabled={page <= 1}
                className="px-2.5 py-1 rounded-lg text-xs font-medium border border-gray-200 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-gray-50 transition-colors">←</button>
            {getPages().map((p, i) => typeof p === 'string' ? (
                <span key={`e${i}`} className="px-1 text-xs text-gray-400">...</span>
            ) : (
                <button key={p} onClick={() => onPageChange(p)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${page === p ? 'bg-emerald-500 text-white' : 'border border-gray-200 text-gray-600 hover:bg-gray-50'}`}>{p}</button>
            ))}
            <button onClick={() => onPageChange(page + 1)} disabled={page >= totalPages}
                className="px-2.5 py-1 rounded-lg text-xs font-medium border border-gray-200 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-gray-50 transition-colors">→</button>
        </div>
    );
}

import { useUser } from '@/hooks/useUser';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';

const GoodsReceiveReportTab = dynamic(
    () => import('@/components/reports/goods-receive/GoodsReceiveReportTab'),
    { loading: () => <LoadingSpinner /> }
);
const VendorCustomerPromoSection = dynamic(
    () => import('@/components/reports/vendor-customers/VendorCustomerPromoSection'),
    { loading: () => <LoadingSpinner /> }
);

// ==================== MAIN PAGE ====================
export default function ReportsPage() {
    const router = useRouter();
    const user = useUser();
    const [activeTab, setActiveTab] = useState<'sales' | 'inventory' | 'goodsReceive' | 'financial'>('sales');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');

    useEffect(() => {
        if (user) {
            const hasAccess = user.role === 'ADMIN' || user.allowedMenus?.includes('/reports');
            if (!hasAccess) {
                router.push('/');
            }
        }
    }, [user, router]);

    if (!user) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }

    const hasAccess = user.role === 'ADMIN' || user.allowedMenus?.includes('/reports');
    if (!hasAccess) return null;

    return (
        <div className="space-y-4">
            <PeriodFilter dateFrom={dateFrom} dateTo={dateTo} onChange={(f, t) => { setDateFrom(f); setDateTo(t); }} />
            <div className="flex bg-gray-100 rounded-xl p-1 gap-1 overflow-x-auto">
                {[
                    { key: 'sales' as const, label: '💰 ยอดขาย' },
                    { key: 'inventory' as const, label: '📦 สต๊อก' },
                    ...(user.role === 'ADMIN'
                        ? [
                              { key: 'goodsReceive' as const, label: '📥 รับสินค้าเข้า' },
                              { key: 'financial' as const, label: '🏦 การเงิน' },
                          ]
                        : []),
                ].map(tab => (
                    <button key={tab.key} onClick={() => setActiveTab(tab.key)}
                        className={`flex-1 px-4 py-2.5 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${activeTab === tab.key ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                    >{tab.label}</button>
                ))}
            </div>
            {activeTab === 'sales' && <SalesTab dateFrom={dateFrom} dateTo={dateTo} />}
            {activeTab === 'inventory' && <InventoryTab dateFrom={dateFrom} dateTo={dateTo} />}
            {activeTab === 'goodsReceive' && user.role === 'ADMIN' && <GoodsReceiveReportTab dateFrom={dateFrom} dateTo={dateTo} />}
            {activeTab === 'financial' && user.role === 'ADMIN' && <FinancialTab dateFrom={dateFrom} dateTo={dateTo} />}
        </div>
    );
}

// ==================== SALES TAB ====================
function SalesTab({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
    const [section, setSection] = useState<'overview' | 'products' | 'customers' | 'vendorCustomers' | 'detail'>('overview');
    const [salesData, setSalesData] = useState<Awaited<ReturnType<typeof getSalesOverview>> | null>(null);
    const [productData, setProductData] = useState<Awaited<ReturnType<typeof getTopProducts>> | null>(null);
    const [customerData, setCustomerData] = useState<Awaited<ReturnType<typeof getCustomerReport>> | null>(null);
    const [detailData, setDetailData] = useState<Awaited<ReturnType<typeof getSalesDetail>> | null>(null);
    const [loading, setLoading] = useState(true);
    const [detailSearch, setDetailSearch] = useState('');
    const [detailWarehouse, setDetailWarehouse] = useState('');
    const [detailPaymentMethod, setDetailPaymentMethod] = useState('');
    const [detailPage, setDetailPage] = useState(1);
    const [customerSearch, setCustomerSearch] = useState('');
    const [customerPage, setCustomerPage] = useState(1);
    const [productSearchInCust, setProductSearchInCust] = useState('');
    const [productSearch, setProductSearch] = useState('');
    const [productPage, setProductPage] = useState(1);
    const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
    const [customerItems, setCustomerItems] = useState<{ saleNumber: string; createdAt: string; productName: string; productCode: string; quantity: number; unit: string; unitPrice: number; total: number; warehouse: string }[]>([]);
    const [loadingCustomerItems, setLoadingCustomerItems] = useState(false);
    const [customerItemSearch, setCustomerItemSearch] = useState('');
    const [customerItemPage, setCustomerItemPage] = useState(1);
    const CUST_ITEM_PAGE = 10;

    const toggleCustomerDetail = async (customerId: string) => {
        if (selectedCustomerId === customerId) { setSelectedCustomerId(null); return; }
        setSelectedCustomerId(customerId);
        setCustomerItemSearch(productSearchInCust || '');
        setCustomerItemPage(1);

        const existingCust = customerData?.find(c => c.id === customerId);
        if (existingCust && existingCust.items && existingCust.items.length > 0) {
            setCustomerItems(existingCust.items.map(it => ({
                saleNumber: it.saleNumber,
                createdAt: it.createdAt,
                productName: it.productName,
                productCode: it.productCode,
                quantity: it.quantity,
                unit: it.unit,
                unitPrice: it.unitPrice,
                total: it.totalPrice,
                warehouse: it.warehouse,
            })));
            return;
        }

        setLoadingCustomerItems(true);
        try {
            const params = new URLSearchParams();
            if (dateFrom) params.set('from', dateFrom);
            if (dateTo) params.set('to', dateTo);
            const res = await fetch(`/api/customers/${customerId}?${params.toString()}`);
            const data = await res.json();
            const rows = (data.sales || []).flatMap((sale: { saleNumber: string; createdAt: string; items: { id?: string; quantity: number; unitPrice: number; totalPrice: number; product: { name: string; code: string; unit?: string }; warehouse: { name: string } }[] }) =>
                (sale.items || []).map((it: { id?: string; quantity: number; unitPrice: number; totalPrice: number; product: { name: string; code: string; unit?: string }; warehouse: { name: string } }) => ({
                    saleNumber: sale.saleNumber, createdAt: sale.createdAt,
                    productName: it.product.name, productCode: it.product.code,
                    quantity: it.quantity, unit: it.product.unit || '', unitPrice: Number(it.unitPrice), total: Number(it.totalPrice),
                    warehouse: it.warehouse?.name || '-',
                }))
            );
            setCustomerItems(rows);
        } catch { setCustomerItems([]); }
        setLoadingCustomerItems(false);
    };

    const loadData = useCallback(async () => {
        if (section === 'vendorCustomers') {
            setLoading(false);
            return;
        }
        setLoading(true);
        try {
            if (section === 'overview') { const d = await getSalesOverview(dateFrom, dateTo); setSalesData(JSON.parse(JSON.stringify(d))); }
            else if (section === 'products') { const d = await getTopProducts(dateFrom, dateTo); setProductData(JSON.parse(JSON.stringify(d))); }
            else if (section === 'customers') { const d = await getCustomerReport(dateFrom, dateTo); setCustomerData(JSON.parse(JSON.stringify(d))); }
            else if (section === 'detail') { const d = await getSalesDetail(dateFrom, dateTo); setDetailData(JSON.parse(JSON.stringify(d))); }
        } catch (e) { console.error(e); }
        setLoading(false);
    }, [section, dateFrom, dateTo]);

    useEffect(() => { loadData(); }, [loadData]);

    const handleExportSales = () => {
        if (!salesData) return;
        const rows: Record<string, unknown>[] = salesData.byWarehouse.map(w => ({ 'คลังสินค้า': w.warehouseName, 'ยอดขาย': w.totalAmount, 'จำนวนบิล': w.count }));
        if ((salesData.vatTotal || 0) > 0) {
            rows.push({ 'คลังสินค้า': 'ยอดขายก่อน VAT', 'ยอดขาย': salesData.netBeforeVat || 0, 'จำนวนบิล': salesData.totalCount });
            rows.push({ 'คลังสินค้า': 'ภาษีขาย (VAT)', 'ยอดขาย': salesData.vatTotal || 0, 'จำนวนบิล': salesData.totalCount });
        }
        rows.push({ 'คลังสินค้า': 'รวมทั้งสิ้น', 'ยอดขาย': salesData.totalAmount, 'จำนวนบิล': salesData.totalCount });
        if ((salesData as any).byPaymentMethod) {
            const pm = (salesData as any).byPaymentMethod;
            rows.push({ 'คลังสินค้า': '---', 'ยอดขาย': 0, 'จำนวนบิล': 0 });
            rows.push({ 'คลังสินค้า': 'ช่องทาง: เงินสด', 'ยอดขาย': pm.cash.total, 'จำนวนบิล': pm.cash.count });
            rows.push({ 'คลังสินค้า': 'ช่องทาง: โอนเงิน', 'ยอดขาย': pm.transfer.total, 'จำนวนบิล': pm.transfer.count });
            rows.push({ 'คลังสินค้า': 'ช่องทาง: เช็ค', 'ยอดขาย': pm.cheque.total, 'จำนวนบิล': pm.cheque.count });
            rows.push({ 'คลังสินค้า': 'ช่องทาง: เครดิต/ค้างชำระ', 'ยอดขาย': pm.credit.total, 'จำนวนบิล': pm.credit.count });
        }
        exportToExcel(rows, `รายงานยอดขาย_${dateFrom || 'all'}_${dateTo || 'all'}`);
    };
    const handleExportProducts = () => {
        if (!productData) return;
        const pq = productSearch.toLowerCase().trim();
        const filtered = pq
            ? productData.topProducts.filter(p => p.name.toLowerCase().includes(pq) || p.code.toLowerCase().includes(pq) || p.group.toLowerCase().includes(pq))
            : productData.topProducts;
        exportToExcel(filtered.map(p => ({ 'รหัส': p.code, 'ชื่อสินค้า': p.name, 'หมวดหมู่': p.group, 'จำนวนขาย': p.quantity, 'ยอดขาย': p.totalAmount, 'จำนวนบิล': p.orderCount })),
            `สินค้าขายดี_${dateFrom || 'all'}_${dateTo || 'all'}`);
    };
    const handleExportCustomers = () => {
        if (!customerData) return;
        const cq = customerSearch.toLowerCase().trim();
        const pq = productSearchInCust.toLowerCase().trim();

        const rows: Record<string, unknown>[] = [];
        for (const c of customerData) {
            const matchCust = !cq ||
                c.name.toLowerCase().includes(cq) ||
                c.group.toLowerCase().includes(cq) ||
                (c.phone && c.phone.includes(cq));
            if (!matchCust) continue;

            const items = c.items || [];
            const matchingItems = items.filter(item => {
                if (!pq) return true;
                return item.productName.toLowerCase().includes(pq) ||
                       item.productCode.toLowerCase().includes(pq);
            });

            if (matchingItems.length === 0) {
                // If no product filter was entered and customer has summary amounts, export 1 summary row
                if (!pq && (c.totalAmount > 0 || c.orderCount > 0)) {
                    rows.push({
                        'ชื่อลูกค้า': c.name,
                        'กลุ่มลูกค้า': c.group,
                        'เบอร์โทร': c.phone || '-',
                        'เลขที่บิล': '-',
                        'วันที่ขาย': '-',
                        'รหัสสินค้า': '-',
                        'ชื่อสินค้า': '-',
                        'จำนวน': 0,
                        'หน่วย': '-',
                        'ราคา/หน่วย': 0,
                        'ยอดรวม': c.totalAmount,
                        'คลังสินค้า': '-',
                    });
                }
                continue;
            }

            for (const item of matchingItems) {
                rows.push({
                    'ชื่อลูกค้า': c.name,
                    'กลุ่มลูกค้า': c.group,
                    'เบอร์โทร': c.phone || '-',
                    'เลขที่บิล': item.saleNumber,
                    'วันที่ขาย': item.createdAt ? new Date(item.createdAt).toLocaleDateString('th-TH') : '-',
                    'รหัสสินค้า': item.productCode,
                    'ชื่อสินค้า': item.productName,
                    'จำนวน': item.quantity,
                    'หน่วย': item.unit || '-',
                    'ราคา/หน่วย': item.unitPrice,
                    'ยอดรวม': item.totalPrice,
                    'คลังสินค้า': item.warehouse,
                });
            }
        }

        if (rows.length === 0) {
            alert('ไม่พบข้อมูลตามเงื่อนไขที่ค้นหา');
            return;
        }

        let filenameSuffix = '';
        if (cq) filenameSuffix += `_ลูกค้า-${cq}`;
        if (pq) filenameSuffix += `_สินค้า-${pq}`;
        exportToExcel(rows, `รายงานยอดขายตามลูกค้า_${dateFrom || 'all'}_${dateTo || 'all'}${filenameSuffix}`);
    };

    const handleExportSingleCustomer = (c: NonNullable<typeof customerData>[number]) => {
        const sq = customerItemSearch.toLowerCase().trim();
        const sourceItems = customerItems.length > 0 ? customerItems : (c.items || []).map(it => ({
            saleNumber: it.saleNumber,
            createdAt: it.createdAt,
            productName: it.productName,
            productCode: it.productCode,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            total: it.totalPrice,
            warehouse: it.warehouse,
        }));

        const itemsToExport = sq
            ? sourceItems.filter(i =>
                i.productName.toLowerCase().includes(sq) ||
                i.productCode.toLowerCase().includes(sq) ||
                i.saleNumber.toLowerCase().includes(sq)
              )
            : sourceItems;

        if (itemsToExport.length === 0) {
            alert('ไม่พบรายการสินค้า');
            return;
        }

        const rows = itemsToExport.map(item => ({
            'ชื่อลูกค้า': c.name,
            'กลุ่มลูกค้า': c.group,
            'เบอร์โทร': c.phone || '-',
            'เลขที่บิล': item.saleNumber,
            'วันที่ขาย': item.createdAt ? new Date(item.createdAt).toLocaleDateString('th-TH') : '-',
            'รหัสสินค้า': item.productCode,
            'ชื่อสินค้า': item.productName,
            'จำนวน': item.quantity,
            'หน่วย': item.unit || '-',
            'ราคา/หน่วย': item.unitPrice,
            'ยอดรวม': item.total,
            'คลังสินค้า': item.warehouse,
        }));

        let filenameSuffix = '';
        if (sq) filenameSuffix += `_ค้นหา-${sq}`;
        exportToExcel(rows, `ยอดขายลูกค้า_${c.name}_${dateFrom || 'all'}_${dateTo || 'all'}${filenameSuffix}`);
    };
    const handleExportDetail = () => {
        if (!detailData) return;
        // Apply same filters as the display
        const q = detailSearch.toLowerCase().trim();
        const filtered = detailData
            .map(sale => {
                if (detailPaymentMethod && sale.paymentMethod !== detailPaymentMethod) return null;
                const items = sale.items.filter(item => {
                    if (detailWarehouse && item.warehouse !== detailWarehouse) return false;
                    return true;
                });
                if (items.length === 0) return null;
                if (q) {
                    const saleMatch = sale.saleNumber.toLowerCase().includes(q) || sale.customer.toLowerCase().includes(q);
                    const itemMatch = items.some(i => i.productName.toLowerCase().includes(q) || i.productCode.toLowerCase().includes(q));
                    if (!saleMatch && !itemMatch) return null;
                }
                return { ...sale, items };
            })
            .filter(Boolean) as typeof detailData;
        const rows: Record<string, unknown>[] = [];
        for (const s of filtered) {
            const payLabel = s.paymentMethod === 'CASH' ? 'เงินสด'
                : s.paymentMethod === 'TRANSFER' ? 'โอนเงิน'
                : s.paymentMethod === 'CHEQUE' ? 'เช็ค'
                : s.paymentMethod === 'CREDIT' ? 'เครดิต'
                : s.paymentMethod === 'SPLIT' ? 'หลายช่องทาง'
                : s.paymentMethod;
            for (const item of s.items) {
                rows.push({
                    'เลขที่': s.saleNumber, 'ลูกค้า': s.customer, 'วันที่': new Date(s.createdAt).toLocaleDateString('th-TH'), 'ชำระ': payLabel,
                    'สินค้า': item.productName, 'รหัส': item.productCode, 'คลัง': item.warehouse, 'จำนวน': item.quantity, 'ราคา/หน่วย': item.unitPrice, 'รวม': item.totalPrice
                });
            }
        }
        exportToExcel(rows, `รายละเอียดขาย_${dateFrom || 'all'}_${dateTo || 'all'}`);
    };

    return (
        <div className="space-y-4">
            <div className="flex gap-2 flex-wrap">
                {[
                    { key: 'overview' as const, label: '📊 ยอดขายรวม' },
                    { key: 'products' as const, label: '🏆 ตามสินค้า' },
                    { key: 'customers' as const, label: '👥 ตามลูกค้า' },
                    { key: 'vendorCustomers' as const, label: '🎯 ลูกค้าตามผู้ขาย' },
                    { key: 'detail' as const, label: '📋 รายละเอียด' },
                ].map(s => (
                    <button key={s.key} onClick={() => setSection(s.key)}
                        className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${section === s.key ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}
                    >{s.label}</button>
                ))}
            </div>

            {section === 'vendorCustomers' ? (
                <VendorCustomerPromoSection dateFrom={dateFrom} dateTo={dateTo} />
            ) : loading ? <LoadingSpinner /> : (
                <>
                    {section === 'overview' && salesData && (
                        <SalesOverviewSection
                            salesData={salesData}
                            onExport={handleExportSales}
                        />
                    )}

                    {section === 'products' && productData && (() => {
                        const pq = productSearch.toLowerCase().trim();
                        const filteredProducts = pq
                            ? productData.topProducts.filter(p => p.name.toLowerCase().includes(pq) || p.code.toLowerCase().includes(pq) || p.group.toLowerCase().includes(pq))
                            : productData.topProducts;
                        const prodTotalPages = Math.ceil(filteredProducts.length / PAGE_SIZE);
                        const prodPageData = filteredProducts.slice((productPage - 1) * PAGE_SIZE, productPage * PAGE_SIZE);
                        return (
                            <div className="space-y-4">
                                <div className="flex items-center gap-3 flex-wrap">
                                    <div className="flex-1 min-w-[200px]">
                                        <input type="text" value={productSearch}
                                            onChange={e => { setProductSearch(e.target.value); setProductPage(1); }}
                                            placeholder="🔍 ค้นหาสินค้า..."
                                            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400" />
                                    </div>
                                    <p className="text-sm text-gray-500 shrink-0">{filteredProducts.length} รายการ</p>
                                    <ExportButton onClick={handleExportProducts} />
                                </div>
                                <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                    <h3 className="font-semibold text-gray-800 text-sm mb-3">🏆 สินค้าขายดี</h3>
                                    {filteredProducts.length === 0 ? <p className="text-gray-400 text-sm text-center py-4">ไม่พบข้อมูล</p> : (
                                        <>
                                            <table className="w-full">
                                                <thead>
                                                    <tr className="text-xs text-gray-500 border-b border-gray-100">
                                                        <th className="text-left py-2 pr-2">#</th>
                                                        <th className="text-left py-2">สินค้า</th>
                                                        <th className="text-right py-2">จำนวน</th>
                                                        <th className="text-right py-2">ยอดขาย</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {prodPageData.map((p, i) => (
                                                        <tr key={p.productId} className="border-b border-gray-50">
                                                            <td className="py-2 pr-2 text-sm text-gray-400">{(productPage - 1) * PAGE_SIZE + i + 1}</td>
                                                            <td className="py-2">
                                                                <p className="text-sm font-medium text-gray-800">{p.name}</p>
                                                                <p className="text-xs text-gray-400">{p.code} · {p.group}</p>
                                                            </td>
                                                            <td className="py-2 text-right text-sm text-gray-600">{p.quantity}</td>
                                                            <td className="py-2 text-right text-sm font-semibold text-emerald-600">{formatCurrency(p.totalAmount)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                            <Pagination page={productPage} totalPages={prodTotalPages} onPageChange={setProductPage} />
                                        </>
                                    )}
                                </div>
                                {productData.byCategory.length > 0 && (() => {
                                    const maxCategoryAmount = Math.max(
                                        ...productData.byCategory.map(x => x.totalAmount),
                                        1
                                    );
                                    return (
                                        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                            <h3 className="font-semibold text-gray-800 text-sm mb-3">📁 ตามหมวดหมู่</h3>
                                            {productData.byCategory.map((c, i) => (
                                                <div key={i} className="mb-2">
                                                    <div className="flex justify-between text-sm mb-1"><span className="text-gray-700">{c.category}</span><span className="font-semibold text-gray-800">{formatCurrency(c.totalAmount)}</span></div>
                                                    <div className="h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full" style={{ width: `${(c.totalAmount / maxCategoryAmount) * 100}%` }} /></div>
                                                </div>
                                            ))}
                                        </div>
                                    );
                                })()}
                                {productData.slowMovers.length > 0 && (
                                    <div className="bg-white rounded-xl border border-orange-100 shadow-sm p-4">
                                        <h3 className="font-semibold text-orange-600 text-sm mb-3">🐌 สินค้าไม่มีการขาย</h3>
                                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                            {productData.slowMovers.map(p => (
                                                <div key={p.id} className="bg-orange-50 rounded-lg px-3 py-2">
                                                    <p className="text-sm font-medium text-gray-700 truncate">{p.name}</p>
                                                    <p className="text-xs text-gray-400">{p.code}</p>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })()}

                    {
                        section === 'customers' && customerData && (() => {
                            const cq = customerSearch.toLowerCase().trim();
                            const pq = productSearchInCust.toLowerCase().trim();
                            const filteredCustomers = customerData.filter(c => {
                                const matchCust = !cq ||
                                    c.name.toLowerCase().includes(cq) ||
                                    c.group.toLowerCase().includes(cq) ||
                                    (c.phone && c.phone.includes(cq));
                                const matchProd = !pq ||
                                    (c.items || []).some(i =>
                                        i.productName.toLowerCase().includes(pq) ||
                                        i.productCode.toLowerCase().includes(pq)
                                    );
                                return matchCust && matchProd;
                            });
                            const custTotalPages = Math.ceil(filteredCustomers.length / PAGE_SIZE);
                            const custPageData = filteredCustomers.slice((customerPage - 1) * PAGE_SIZE, customerPage * PAGE_SIZE);
                            return (
                                <div className="space-y-4">
                                    <div className="flex items-center gap-3 flex-wrap">
                                        <div className="flex-1 min-w-[180px]">
                                            <input type="text" value={customerSearch}
                                                onChange={e => { setCustomerSearch(e.target.value); setCustomerPage(1); }}
                                                placeholder="🔍 ค้นหาลูกค้า (ชื่อ/เบอร์/กลุ่ม)..."
                                                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400" />
                                        </div>
                                        <div className="flex-1 min-w-[180px]">
                                            <input type="text" value={productSearchInCust}
                                                onChange={e => { setProductSearchInCust(e.target.value); setCustomerPage(1); }}
                                                placeholder="🔍 กรองตามสินค้า (ชื่อ/รหัส)..."
                                                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400" />
                                        </div>
                                        {(customerSearch || productSearchInCust) && (
                                            <button
                                                type="button"
                                                onClick={() => { setCustomerSearch(''); setProductSearchInCust(''); setCustomerPage(1); }}
                                                className="px-2.5 py-2 text-xs text-gray-500 hover:text-red-600 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors shrink-0"
                                                title="ล้างตัวกรอง"
                                            >
                                                ✕ ล้างค้นหา
                                            </button>
                                        )}
                                        <p className="text-sm text-gray-500 shrink-0">{filteredCustomers.length} ราย</p>
                                        <ExportButton onClick={handleExportCustomers} label="Export Excel" />
                                    </div>
                                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                        {filteredCustomers.length === 0 ? <p className="text-gray-400 text-sm text-center py-4">ไม่พบข้อมูล</p> : (
                                            <>
                                                <table className="w-full"><thead><tr className="text-xs text-gray-500 border-b border-gray-100">
                                                    <th className="text-left py-2">ลูกค้า</th><th className="text-right py-2">บิล</th>
                                                    <th className="text-right py-2">ยอดรวม</th>
                                                </tr></thead><tbody>
                                                        {custPageData.map(c => {
                                                            const isSelected = selectedCustomerId === c.id;
                                                            const matchingItems = pq
                                                                ? (c.items || []).filter(i => i.productName.toLowerCase().includes(pq) || i.productCode.toLowerCase().includes(pq))
                                                                : (c.items || []);
                                                            const matchingTotal = matchingItems.reduce((s, it) => s + it.totalPrice, 0);

                                                            return (
                                                                <React.Fragment key={c.id}>
                                                                    <tr className={`border-b border-gray-50 cursor-pointer transition-colors ${isSelected ? 'bg-emerald-50' : 'hover:bg-gray-50'}`}
                                                                        onClick={() => toggleCustomerDetail(c.id)}>
                                                                        <td className="py-2">
                                                                            <div className="flex items-center gap-1.5">
                                                                                <span className="text-gray-400 text-xs">{isSelected ? '▾' : '▸'}</span>
                                                                                <div>
                                                                                    <p className="text-sm font-medium text-gray-800">{c.name}</p>
                                                                                    <p className="text-xs text-gray-400">{c.group}{c.phone ? ` • ${c.phone}` : ''}</p>
                                                                                    {pq && (
                                                                                        <p className="text-[11px] text-emerald-600 font-medium">
                                                                                            ตรงกับสินค้า: {matchingItems.length} รายการ
                                                                                        </p>
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                        </td>
                                                                        <td className="py-2 text-right text-sm text-gray-600">{c.orderCount}</td>
                                                                        <td className="py-2 text-right text-sm">
                                                                            <span className="font-semibold text-emerald-600">
                                                                                {formatCurrency(pq ? matchingTotal : c.totalAmount)}
                                                                            </span>
                                                                            {pq && (
                                                                                <p className="text-[10px] text-gray-400">จากยอดรวม {formatCurrency(c.totalAmount)}</p>
                                                                            )}
                                                                        </td>
                                                                    </tr>
                                                                    {isSelected && (
                                                                        <tr><td colSpan={3} className="p-0">
                                                                            <div className="bg-emerald-50/50 border-y border-emerald-100 px-4 py-3">
                                                                                {loadingCustomerItems ? (
                                                                                    <p className="text-xs text-gray-400 text-center py-3">กำลังโหลด...</p>
                                                                                ) : customerItems.length === 0 ? (
                                                                                    <p className="text-xs text-gray-400 text-center py-3">ไม่พบรายการสินค้า</p>
                                                                                ) : (() => {
                                                                                    const sq = customerItemSearch.toLowerCase().trim();
                                                                                    const filteredItems = sq ? customerItems.filter(i => i.productName.toLowerCase().includes(sq) || i.productCode.toLowerCase().includes(sq) || i.saleNumber.toLowerCase().includes(sq)) : customerItems;
                                                                                    const totalItemPages = Math.ceil(filteredItems.length / CUST_ITEM_PAGE);
                                                                                    const pagedItems = filteredItems.slice((customerItemPage - 1) * CUST_ITEM_PAGE, customerItemPage * CUST_ITEM_PAGE);
                                                                                    return (
                                                                                        <>
                                                                                            <div className="flex items-center gap-2 mb-2">
                                                                                                <input type="text" value={customerItemSearch}
                                                                                                    onChange={e => { setCustomerItemSearch(e.target.value); setCustomerItemPage(1); }}
                                                                                                    onClick={e => e.stopPropagation()}
                                                                                                    placeholder="🔍 ค้นหาสินค้า / เลขที่บิล..."
                                                                                                    className="flex-1 px-2.5 py-1.5 border border-emerald-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-400/30 bg-white" />
                                                                                                <span className="text-xs text-gray-500 shrink-0">{filteredItems.length} รายการ</span>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={(e) => {
                                                                                                        e.stopPropagation();
                                                                                                        handleExportSingleCustomer(c);
                                                                                                    }}
                                                                                                    className="px-2.5 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-medium hover:bg-emerald-700 transition-all shrink-0 flex items-center gap-1 shadow-sm"
                                                                                                    title="ส่งออกเฉพาะลูกค้านี้เป็น Excel"
                                                                                                >
                                                                                                    📥 Export ลูกค้านี้
                                                                                                </button>
                                                                                            </div>
                                                                                            {filteredItems.length === 0 ? (
                                                                                                <p className="text-xs text-gray-400 text-center py-2">ไม่พบสินค้าที่ค้นหา</p>
                                                                                            ) : (
                                                                                                <>
                                                                                                    <table className="w-full text-xs">
                                                                                                        <thead><tr className="text-gray-500 border-b border-emerald-100">
                                                                                                            <th className="text-left py-1.5 font-medium">เลขที่บิล</th>
                                                                                                            <th className="text-left py-1.5 font-medium">สินค้า</th>
                                                                                                            <th className="text-left py-1.5 font-medium">รหัส</th>
                                                                                                            <th className="text-right py-1.5 font-medium">จำนวน</th>
                                                                                                            <th className="text-right py-1.5 font-medium">ราคา/หน่วย</th>
                                                                                                            <th className="text-right py-1.5 font-medium">รวม</th>
                                                                                                            <th className="text-left py-1.5 font-medium">คลัง</th>
                                                                                                        </tr></thead>
                                                                                                        <tbody>
                                                                                                            {pagedItems.map((item, idx) => (
                                                                                                                <tr key={idx} className="border-b border-emerald-50 last:border-0">
                                                                                                                    <td className="py-1.5 text-blue-600 font-medium">{item.saleNumber}</td>
                                                                                                                    <td className="py-1.5 text-gray-700 font-medium">{item.productName}</td>
                                                                                                                    <td className="py-1.5 text-gray-400">{item.productCode}</td>
                                                                                                                    <td className="py-1.5 text-right text-gray-700">{item.quantity} {item.unit}</td>
                                                                                                                    <td className="py-1.5 text-right text-gray-500">{formatCurrency(item.unitPrice)}</td>
                                                                                                                    <td className="py-1.5 text-right font-medium text-gray-800">{formatCurrency(item.total)}</td>
                                                                                                                    <td className="py-1.5 text-gray-400">{item.warehouse}</td>
                                                                                                                </tr>
                                                                                                            ))}
                                                                                                        </tbody>
                                                                                                    </table>
                                                                                                    {totalItemPages > 1 && (
                                                                                                        <div className="flex justify-end mt-2 text-xs text-gray-500">
                                                                                                            <div className="flex items-center gap-2" onClick={e => e.stopPropagation()}>
                                                                                                                <button disabled={customerItemPage <= 1} onClick={() => setCustomerItemPage(p => p - 1)}
                                                                                                                    className="px-2 py-0.5 rounded border border-gray-200 disabled:opacity-30 hover:bg-gray-100">←</button>
                                                                                                                <span className="font-medium">{customerItemPage}/{totalItemPages}</span>
                                                                                                                <button disabled={customerItemPage >= totalItemPages} onClick={() => setCustomerItemPage(p => p + 1)}
                                                                                                                    className="px-2 py-0.5 rounded border border-gray-200 disabled:opacity-30 hover:bg-gray-100">→</button>
                                                                                                            </div>
                                                                                                        </div>
                                                                                                    )}
                                                                                                </>
                                                                                            )}
                                                                                        </>
                                                                                    );
                                                                                })()}
                                                                            </div>
                                                                        </td></tr>
                                                                    )}
                                                                </React.Fragment>
                                                            );
                                                        })}
                                                    </tbody></table>
                                                <Pagination page={customerPage} totalPages={custTotalPages} onPageChange={setCustomerPage} />
                                            </>
                                        )}
                                    </div>
                                </div>
                            );
                        })()
                    }

                    {
                        section === 'detail' && detailData && (() => {
                            const warehouses = Array.from(new Set(detailData.flatMap(s => s.items.map(i => i.warehouse)))).sort();
                            const q = detailSearch.toLowerCase().trim();
                            const filtered = detailData
                                .map(sale => {
                                    if (detailPaymentMethod && sale.paymentMethod !== detailPaymentMethod) return null;
                                    const items = sale.items.filter(item => {
                                        if (detailWarehouse && item.warehouse !== detailWarehouse) return false;
                                        return true;
                                    });
                                    if (items.length === 0) return null;
                                    if (q) {
                                        const saleMatch = sale.saleNumber.toLowerCase().includes(q) || sale.customer.toLowerCase().includes(q);
                                        const itemMatch = items.some(i => i.productName.toLowerCase().includes(q) || i.productCode.toLowerCase().includes(q));
                                        if (!saleMatch && !itemMatch) return null;
                                    }
                                    return { ...sale, items };
                                })
                                .filter(Boolean) as typeof detailData;
                            const detailTotalPages = Math.ceil(filtered.length / PAGE_SIZE);
                            const pageFiltered = filtered.slice((detailPage - 1) * PAGE_SIZE, detailPage * PAGE_SIZE);

                            return (
                                <div className="space-y-4">
                                    <div className="flex items-center gap-3 flex-wrap">
                                        <div className="flex-1 min-w-[200px]">
                                            <input type="text" value={detailSearch}
                                                onChange={e => { setDetailSearch(e.target.value); setDetailPage(1); }}
                                                placeholder="🔍 ค้นหา เลขที่ / ลูกค้า / สินค้า..."
                                                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400" />
                                        </div>
                                        <select value={detailWarehouse} onChange={e => { setDetailWarehouse(e.target.value); setDetailPage(1); }}
                                            className="px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400 bg-white">
                                            <option value="">🏭 คลังทั้งหมด</option>
                                            {warehouses.map(w => <option key={w} value={w}>{w}</option>)}
                                        </select>
                                        <select value={detailPaymentMethod} onChange={e => { setDetailPaymentMethod(e.target.value); setDetailPage(1); }}
                                            className="px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400 bg-white">
                                            <option value="">💳 ทุกช่องทางชำระ</option>
                                            <option value="CASH">💵 เงินสด</option>
                                            <option value="TRANSFER">📱 เงินโอน</option>
                                            <option value="CHEQUE">📑 เช็ค</option>
                                            <option value="CREDIT">⏳ เครดิต</option>
                                        </select>
                                        <p className="text-sm text-gray-500 shrink-0">{filtered.length} บิล · {filtered.reduce((sum, s) => sum + s.items.length, 0)} รายการ</p>
                                        <ExportButton onClick={handleExportDetail} label="Export รายละเอียด" />
                                    </div>
                                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                                        {filtered.length === 0 ? (
                                            <p className="text-gray-400 text-sm text-center py-8">ไม่พบข้อมูลที่ตรงกับเงื่อนไข</p>
                                        ) : (
                                            <>
                                                <div className="overflow-x-auto">
                                                    <table className="w-full text-sm">
                                                        <thead>
                                                            <tr className="text-xs text-gray-500 border-b border-gray-200 bg-gray-50">
                                                                <th className="text-left py-2.5 px-3 font-medium">เลขที่</th>
                                                                <th className="text-left py-2.5 px-3 font-medium">ลูกค้า</th>
                                                                <th className="text-left py-2.5 px-3 font-medium">สินค้า</th>
                                                                <th className="text-left py-2.5 px-3 font-medium">คลัง</th>
                                                                <th className="text-right py-2.5 px-3 font-medium">จำนวน</th>
                                                                <th className="text-right py-2.5 px-3 font-medium">ราคา/หน่วย</th>
                                                                <th className="text-right py-2.5 px-3 font-medium">รวม</th>
                                                                <th className="text-left py-2.5 px-3 font-medium">ชำระ</th>
                                                                <th className="text-left py-2.5 px-3 font-medium">วันที่</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {pageFiltered.flatMap(sale =>
                                                                sale.items.map((item, idx) => (
                                                                    <tr key={`${sale.id}-${idx}`} className="border-b border-gray-50 hover:bg-gray-50">
                                                                        {idx === 0 && <td className="py-2 px-3 font-medium text-gray-800 align-top" rowSpan={sale.items.length}>{sale.saleNumber}</td>}
                                                                        {idx === 0 && <td className="py-2 px-3 text-gray-600 align-top" rowSpan={sale.items.length}>{sale.customer}</td>}
                                                                        <td className="py-2 px-3"><p className="text-gray-700">{item.productName}</p><p className="text-xs text-gray-400">{item.productCode}</p></td>
                                                                        <td className="py-2 px-3 text-gray-500">{item.warehouse}</td>
                                                                        <td className="py-2 px-3 text-right text-gray-600">{item.quantity}</td>
                                                                        <td className="py-2 px-3 text-right text-gray-500">{formatCurrency(item.unitPrice)}</td>
                                                                        <td className="py-2 px-3 text-right font-medium text-gray-700">{formatCurrency(item.totalPrice)}</td>
                                                                        {idx === 0 && (
                                                                            <td className="py-2 px-3 align-top" rowSpan={sale.items.length}>
                                                                                <span className={`text-xs px-2 py-0.5 rounded-full ${sale.paymentMethod === 'CASH' ? 'bg-green-100 text-green-700' : sale.paymentMethod === 'TRANSFER' ? 'bg-blue-100 text-blue-700' : sale.paymentMethod === 'CHEQUE' ? 'bg-purple-100 text-purple-700' : 'bg-orange-100 text-orange-700'}`}>
                                                                                    {sale.paymentMethod === 'CASH' ? 'เงินสด' : sale.paymentMethod === 'TRANSFER' ? 'โอน' : sale.paymentMethod === 'CHEQUE' ? 'เช็ค' : 'เครดิต'}
                                                                                </span>
                                                                            </td>
                                                                        )}
                                                                        {idx === 0 && <td className="py-2 px-3 text-gray-500 align-top" rowSpan={sale.items.length}>{formatDate(sale.createdAt)}</td>}
                                                                    </tr>
                                                                ))
                                                            )}
                                                        </tbody>
                                                    </table>
                                                </div>
                                                <Pagination page={detailPage} totalPages={detailTotalPages} onPageChange={setDetailPage} />
                                            </>
                                        )}
                                    </div>
                                </div>
                            );
                        })()
                    }
                </>
            )}
        </div >
    );
}

// ==================== INVENTORY TAB ====================
function InventoryTab({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
    const [section, setSection] = useState<'overview' | 'detail' | 'withdrawals' | 'transfers' | 'returns'>('overview');
    const [data, setData] = useState<Awaited<ReturnType<typeof getInventoryReport>> | null>(null);
    const [detailData, setDetailData] = useState<Awaited<ReturnType<typeof getStockDetailReport>> | null>(null);
    const [withdrawalsData, setWithdrawalsData] = useState<{ records: any[]; totalPages: number; total: number; totalCost?: number } | null>(null);
    const [returnsData, setReturnsData] = useState<Awaited<ReturnType<typeof getSaleReturnReport>> | null>(null);
    const [loading, setLoading] = useState(true);
    const [drillDown, setDrillDown] = useState(false);
    const [detailSearch, setDetailSearch] = useState('');
    const [detailPage, setDetailPage] = useState(1);
    const DETAIL_PAGE_SIZE = 15;
    const [withdrawalPage, setWithdrawalPage] = useState(1);
    const [expandedWithdrawalId, setExpandedWithdrawalId] = useState<string | null>(null);
    const [returnsPage, setReturnsPage] = useState(1);
    const [returnsSearch, setReturnsSearch] = useState('');
    const [returnsSearchInput, setReturnsSearchInput] = useState('');
    const [expandedReturnId, setExpandedReturnId] = useState<string | null>(null);

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            if (section === 'overview') {
                const d = await getInventoryReport(); setData(JSON.parse(JSON.stringify(d)));
            } else if (section === 'detail') {
                const d = await getStockDetailReport(dateFrom, dateTo); setDetailData(JSON.parse(JSON.stringify(d)));
            } else if (section === 'withdrawals') {
                const d = await getStockWithdrawals(withdrawalPage, dateFrom, dateTo); setWithdrawalsData(JSON.parse(JSON.stringify(d)));
            } else if (section === 'returns') {
                const d = await getSaleReturnReport({ page: returnsPage, dateFrom, dateTo, search: returnsSearch });
                setReturnsData(JSON.parse(JSON.stringify(d)));
            } else if (section === 'transfers') {
                // Handled inside modular TransfersReportSection
            }
        } catch (e) { console.error(e); }
        setLoading(false);
    }, [section, dateFrom, dateTo, withdrawalPage, returnsPage, returnsSearch]);

    useEffect(() => { loadData(); }, [loadData]);

    const handleExportStock = () => {
        if (!data) return;
        exportToExcel(data.allStocks.map(s => ({
            'รหัสสินค้า': s.code, 'ชื่อสินค้า': s.productName, 'คลัง': s.warehouse,
            'จำนวน': s.quantity, 'ต้นทุนเฉลี่ย': s.avgCost, 'มูลค่า': s.value
        })), 'สินค้าคงคลัง');
    };

    const handleExportDetail = () => {
        if (!detailData) return;
        const q = detailSearch.toLowerCase().trim();
        const filtered = q ? detailData.filter(d => d.productName.toLowerCase().includes(q) || d.productCode.toLowerCase().includes(q)) : detailData;
        exportToExcel(filtered.map(d => ({
            'รหัส': d.productCode, 'สินค้า': d.productName, 'ขายไป': d.qtySold,
            'ยอดขาย': d.revenue, 'ต้นทุน': d.cogs, 'กำไร': d.profit,
            'Margin%': Math.round(d.margin * 100) / 100, 'คงเหลือ': d.stockRemaining,
        })), 'รายงานสินค้า_กำไร');
    };

    const handleExportWithdrawals = () => {
        if (!withdrawalsData) return;
        exportToExcel(withdrawalsData.records.map(r => ({
            'เลขที่ใบเบิก': r.withdrawalNumber,
            'ผู้เบิก': r.requesterName,
            'วันที่': formatDate(r.createdAt),
            'สถานะ': r.status === 'CANCELLED' ? 'ยกเลิก' : 'อนุมัติแล้ว',
            'รายการสินค้า': (r.items || []).map((i: any) => `${i.product?.name || ''} (${i.quantity} ${i.product?.unit || 'ชิ้น'})`).join(', '),
            'ยอดรวมต้นทุน': Number(r.totalAmount),
            'ผู้บันทึก': r.createdBy?.name || '-',
            'หมายเหตุ': r.notes || ''
        })), `รายงานการเบิก_${dateFrom || 'all'}_${dateTo || 'all'}`);
    };

    const handleExportReturns = () => {
        if (!returnsData) return;
        exportToExcel(returnsData.records.map((r: any) => ({
            'เลขที่ใบคืน': r.returnNumber,
            'วันที่คืน': formatDate(r.createdAt),
            'เลขอ้างอิงบิลขาย': r.sale?.saleNumber || '-',
            'ลูกค้า': r.sale?.customer?.name || 'ลูกค้าทั่วไป',
            'รายการสินค้า': r.items.map((i: any) => `${i.product.name} (${i.quantity} ${i.product.unit || 'ชิ้น'})`).join(', '),
            'จำนวนชิ้นรวม': r.items.reduce((s: number, i: any) => s + i.quantity, 0),
            'ยอดเงินคืน': Number(r.totalAmount),
            'ผู้บันทึก': r.createdBy?.name || '-',
            'เหตุผลการคืน': r.reason || '-'
        })), `รายงานการคืนสินค้า_${dateFrom || 'all'}_${dateTo || 'all'}`);
    };

    if (loading) return <LoadingSpinner />;

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <div className="flex gap-2">
                    {[
                        { key: 'overview' as const, label: '📦 ภาพรวมสต็อก' },
                        { key: 'detail' as const, label: '📊 สินค้า / กำไร' },
                        { key: 'withdrawals' as const, label: '📤 รายการเบิกสินค้า' },
                        { key: 'transfers' as const, label: '🔄 รายการโอนย้าย' },
                        { key: 'returns' as const, label: '🔄 รายการคืนสินค้า' },
                    ].map(s => (
                        <button key={s.key} onClick={() => setSection(s.key)}
                            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${section === s.key ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}
                        >{s.label}</button>
                    ))}
                </div>
                <div className="flex gap-2">
                    {section === 'overview' && (
                        <>
                            <button onClick={() => setDrillDown(true)} className="px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 text-gray-500 hover:bg-gray-50">📋 ดูทั้งหมด</button>
                            <ExportButton onClick={handleExportStock} label="Export สต๊อก" />
                        </>
                    )}
                    {section === 'detail' && <ExportButton onClick={handleExportDetail} label="Export กำไร" />}
                    {section === 'withdrawals' && <ExportButton onClick={handleExportWithdrawals} label="Export การเบิก" />}
                    {section === 'returns' && <ExportButton onClick={handleExportReturns} label="Export การคืนสินค้า" />}
                </div>
            </div>

            {section === 'overview' && data && (
                <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-gradient-to-br from-blue-500 to-indigo-600 rounded-xl p-4 text-white">
                            <p className="text-blue-100 text-xs">สินค้าทั้งหมด</p>
                            <p className="text-2xl font-bold mt-1">{data.allStocks.length}</p>
                        </div>
                        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                            <p className="text-gray-400 text-xs">มูลค่ารวม</p>
                            <p className="text-lg font-bold text-gray-800 mt-1">{formatCurrency(data.totalValue)}</p>
                        </div>
                        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                            <p className="text-gray-400 text-xs">จำนวนคงเหลือ</p>
                            <p className="text-lg font-bold text-gray-800 mt-1">{data.allStocks.reduce((sum, s) => sum + s.quantity, 0).toLocaleString()}</p>
                        </div>
                        <div className="bg-white rounded-xl border border-orange-100 shadow-sm p-4">
                            <p className="text-orange-500 text-xs">⚠️ ต่ำกว่า Min</p>
                            <p className="text-lg font-bold text-orange-600 mt-1">{data.lowStockAlerts.length}</p>
                        </div>
                    </div>
                    {data.byWarehouse.length > 0 && (
                        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                            <h3 className="font-semibold text-gray-800 text-sm mb-3">🏭 แยกตามคลัง</h3>
                            {data.byWarehouse.map(wh => (
                                <div key={wh.warehouseId} className="flex items-center justify-between py-1.5">
                                    <span className="text-sm text-gray-700">{wh.warehouseName}</span>
                                    <div className="text-right"><span className="text-sm font-semibold text-gray-800">{formatCurrency(wh.totalValue)}</span><span className="text-xs text-gray-400 ml-2">({wh.totalQuantity} ชิ้น)</span></div>
                                </div>
                            ))}
                        </div>
                    )}
                    {data.lowStockAlerts.length > 0 && (
                        <div className="bg-white rounded-xl border border-orange-100 shadow-sm p-4">
                            <h3 className="font-semibold text-orange-600 text-sm mb-3">⚠️ สินค้าต่ำกว่า Min Stock</h3>
                            <table className="w-full"><thead><tr className="text-xs text-gray-500 border-b border-gray-100">
                                <th className="text-left py-2">สินค้า</th><th className="text-left py-2">คลัง</th>
                                <th className="text-right py-2">คงเหลือ</th><th className="text-right py-2">Min</th>
                            </tr></thead><tbody>
                                    {data.lowStockAlerts.map((s, i) => (
                                        <tr key={i} className="border-b border-gray-50">
                                            <td className="py-2"><p className="text-sm font-medium text-gray-800">{s.productName}</p><p className="text-xs text-gray-400">{s.code}</p></td>
                                            <td className="py-2 text-sm text-gray-600">{s.warehouse}</td>
                                            <td className="py-2 text-right text-sm font-semibold text-red-600">{s.quantity}</td>
                                            <td className="py-2 text-right text-sm text-gray-400">{s.minStock}</td>
                                        </tr>
                                    ))}
                                </tbody></table>
                        </div>
                    )}
                    <DrillDownModal open={drillDown} onClose={() => setDrillDown(false)} title="📦 รายละเอียดสต๊อกทั้งหมด">
                        <div className="flex justify-end mb-3"><ExportButton onClick={handleExportStock} /></div>
                        <table className="w-full text-sm"><thead><tr className="text-xs text-gray-500 border-b border-gray-100">
                            <th className="text-left py-2">สินค้า</th><th className="text-left py-2">รหัส</th>
                            <th className="text-left py-2">คลัง</th><th className="text-right py-2">จำนวน</th>
                            <th className="text-right py-2">ต้นทุน</th><th className="text-right py-2">มูลค่า</th>
                        </tr></thead><tbody>
                                {data.allStocks.map((s, i) => (
                                    <tr key={i} className="border-b border-gray-50">
                                        <td className="py-1.5 text-gray-800">{s.productName}</td>
                                        <td className="py-1.5 text-gray-400">{s.code}</td>
                                        <td className="py-1.5 text-gray-600">{s.warehouse}</td>
                                        <td className="py-1.5 text-right">{s.quantity}</td>
                                        <td className="py-1.5 text-right text-gray-500">{formatCurrency(s.avgCost)}</td>
                                        <td className="py-1.5 text-right font-medium">{formatCurrency(s.value)}</td>
                                    </tr>
                                ))}
                            </tbody></table>
                    </DrillDownModal>
                </>
            )}

            {section === 'detail' && detailData && (() => {
                const q = detailSearch.toLowerCase().trim();
                const filtered = q ? detailData.filter(d => d.productName.toLowerCase().includes(q) || d.productCode.toLowerCase().includes(q)) : detailData;
                const totalPages = Math.ceil(filtered.length / DETAIL_PAGE_SIZE);
                const paged = filtered.slice((detailPage - 1) * DETAIL_PAGE_SIZE, detailPage * DETAIL_PAGE_SIZE);
                const totalRevenue = filtered.reduce((s, d) => s + d.revenue, 0);
                const totalProfit = filtered.reduce((s, d) => s + d.profit, 0);
                const totalCogs = filtered.reduce((s, d) => s + d.cogs, 0);
                const totalSold = filtered.reduce((s, d) => s + d.qtySold, 0);
                return (
                    <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                <p className="text-gray-400 text-xs">สินค้าที่ขาย</p>
                                <p className="text-lg font-bold text-gray-800 mt-1">{filtered.length} รายการ</p>
                            </div>
                            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                <p className="text-gray-400 text-xs">ยอดขายรวม</p>
                                <p className="text-lg font-bold text-emerald-600 mt-1">{formatCurrency(totalRevenue)}</p>
                            </div>
                            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                <p className="text-gray-400 text-xs">ต้นทุนรวม</p>
                                <p className="text-lg font-bold text-gray-800 mt-1">{formatCurrency(totalCogs)}</p>
                            </div>
                            <div className={`bg-white rounded-xl border shadow-sm p-4 ${totalProfit >= 0 ? 'border-emerald-100' : 'border-red-100'}`}>
                                <p className="text-gray-400 text-xs">กำไรรวม</p>
                                <p className={`text-lg font-bold mt-1 ${totalProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatCurrency(totalProfit)}</p>
                            </div>
                        </div>
                        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                            <div className="flex items-center gap-3 mb-3">
                                <div className="flex-1">
                                    <input type="text" value={detailSearch}
                                        onChange={e => { setDetailSearch(e.target.value); setDetailPage(1); }}
                                        placeholder="🔍 ค้นหาสินค้า..."
                                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400" />
                                </div>
                                <span className="text-sm text-gray-500 shrink-0">{filtered.length} รายการ · ขายไป {totalSold} ชิ้น</span>
                            </div>
                            {filtered.length === 0 ? <p className="text-gray-400 text-sm text-center py-4">ไม่พบข้อมูล</p> : (
                                <>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead><tr className="text-xs text-gray-500 border-b border-gray-200 bg-gray-50">
                                                <th className="text-left py-2 px-2 font-medium">สินค้า</th>
                                                <th className="text-left py-2 px-2 font-medium">รหัส</th>
                                                <th className="text-right py-2 px-2 font-medium">ขายไป</th>
                                                <th className="text-right py-2 px-2 font-medium">ยอดขาย</th>
                                                <th className="text-right py-2 px-2 font-medium">ต้นทุน</th>
                                                <th className="text-right py-2 px-2 font-medium">กำไร</th>
                                                <th className="text-right py-2 px-2 font-medium">Margin</th>
                                                <th className="text-right py-2 px-2 font-medium">คงเหลือ</th>
                                            </tr></thead>
                                            <tbody>
                                                {paged.map((d, i) => (
                                                    <tr key={i} className="border-b border-gray-50 hover:bg-gray-50">
                                                        <td className="py-1.5 px-2 font-medium text-gray-800">{d.productName}</td>
                                                        <td className="py-1.5 px-2 text-gray-400">{d.productCode}</td>
                                                        <td className="py-1.5 px-2 text-right text-gray-700">{d.qtySold}</td>
                                                        <td className="py-1.5 px-2 text-right text-emerald-600 font-medium">{formatCurrency(d.revenue)}</td>
                                                        <td className="py-1.5 px-2 text-right text-gray-500">{formatCurrency(d.cogs)}</td>
                                                        <td className={`py-1.5 px-2 text-right font-semibold ${d.profit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatCurrency(d.profit)}</td>
                                                        <td className={`py-1.5 px-2 text-right text-xs ${d.margin >= 20 ? 'text-emerald-600' : d.margin >= 0 ? 'text-orange-500' : 'text-red-600'}`}>{d.margin.toFixed(1)}%</td>
                                                        <td className="py-1.5 px-2 text-right text-gray-700">{d.stockRemaining}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                    <Pagination page={detailPage} totalPages={totalPages} onPageChange={setDetailPage} />
                                </>
                            )}
                        </div>
                    </>
                );
            })()}

            {section === 'withdrawals' && withdrawalsData && (
                <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 space-y-4">
                    <div className="flex justify-between items-center text-sm text-gray-500">
                        <span>รายการใบเบิกทั้งหมด: {withdrawalsData.total} รายการ</span>
                        <span className="font-semibold text-gray-800">มูลค่ารวมต้นทุน (มีผลจริง): {formatCurrency(withdrawalsData.totalCost ?? withdrawalsData.records.reduce((s, r) => s + (r.status === 'CANCELLED' ? 0 : Number(r.totalAmount)), 0))}</span>
                    </div>
                    {withdrawalsData.records.length === 0 ? (
                        <p className="text-gray-400 text-sm text-center py-8">ไม่พบรายการเบิกสินค้าในช่วงเวลานี้</p>
                    ) : (
                        <>
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="text-xs text-gray-500 border-b border-gray-200 bg-gray-50">
                                            <th className="text-left py-2 px-3 font-medium">วันที่</th>
                                            <th className="text-left py-2 px-3 font-medium">เลขที่ใบเบิก</th>
                                            <th className="text-left py-2 px-3 font-medium">ผู้ขอเบิก / ผู้เบิก</th>
                                            <th className="text-left py-2 px-3 font-medium">ผู้บันทึก</th>
                                            <th className="text-center py-2 px-3 font-medium">สถานะ</th>
                                            <th className="text-right py-2 px-3 font-medium">จำนวนรายการ</th>
                                            <th className="text-right py-2 px-3 font-medium">มูลค่าต้นทุนรวม</th>
                                            <th className="text-center py-2 px-3 font-medium">ดูสินค้า</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {withdrawalsData.records.map((r, idx) => {
                                            const isCancelled = r.status === 'CANCELLED';
                                            const isExpanded = expandedWithdrawalId === r.id;
                                            const itemsList: any[] = Array.isArray(r.items) ? r.items : [];
                                            return (
                                                <React.Fragment key={r.id || idx}>
                                                    <tr className={`hover:bg-violet-50/40 transition-colors ${isCancelled ? 'bg-gray-50/50 opacity-75' : ''}`}>
                                                        <td className="py-2.5 px-3 text-xs text-gray-500 whitespace-nowrap">
                                                            {new Date(r.createdAt).toLocaleString('th-TH')}
                                                        </td>
                                                        <td className="py-2.5 px-3 font-medium whitespace-nowrap">
                                                            <button
                                                                type="button"
                                                                onClick={() => setExpandedWithdrawalId(isExpanded ? null : r.id)}
                                                                className={`hover:underline text-left cursor-pointer ${isCancelled ? 'text-gray-400 line-through' : 'text-violet-600 hover:text-violet-800'}`}
                                                                title="คลิกเพื่อดูรายการสินค้าในบิลเบิกนี้"
                                                            >
                                                                {r.withdrawalNumber}
                                                            </button>
                                                        </td>
                                                        <td className="py-2.5 px-3 text-gray-700">
                                                            {r.requesterName}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-xs text-gray-500">
                                                            {r.createdBy?.name || '-'}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-center">
                                                            <StatusBadge status={r.status} />
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right text-gray-600 whitespace-nowrap">
                                                            {r._count?.items ?? itemsList.length} รายการ
                                                        </td>
                                                        <td className={`py-2.5 px-3 text-right font-semibold whitespace-nowrap ${isCancelled ? 'line-through text-gray-400' : 'text-red-600'}`}>
                                                            {formatCurrency(Number(r.totalAmount))}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                                            <button
                                                                type="button"
                                                                onClick={() => setExpandedWithdrawalId(isExpanded ? null : r.id)}
                                                                className="px-2.5 py-1 text-xs font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 rounded border border-violet-200 transition-colors cursor-pointer"
                                                            >
                                                                {isExpanded ? '▲ ย่อ' : '▼ สินค้า'}
                                                            </button>
                                                        </td>
                                                    </tr>
                                                    {isExpanded && (
                                                        <tr className="bg-violet-50/20">
                                                            <td colSpan={8} className="p-3 pl-6 sm:pl-8">
                                                                <div className="bg-white rounded-lg border border-violet-200/70 p-3 shadow-xs space-y-2.5">
                                                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                                                                        <div className="flex flex-wrap items-center gap-2">
                                                                            <span className="font-semibold text-gray-700">
                                                                                📤 รายการสินค้าในบิลเบิก {r.withdrawalNumber}
                                                                            </span>
                                                                            {r.approverName && (
                                                                                <span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                                                                                    ผู้อนุมัติ: {r.approverName}
                                                                                </span>
                                                                            )}
                                                                            {r.packerName && (
                                                                                <span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                                                                                    ผู้จัดของ: {r.packerName}
                                                                                </span>
                                                                            )}
                                                                            {r.withdrawerName && (
                                                                                <span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                                                                                    ผู้เบิก: {r.withdrawerName}
                                                                                </span>
                                                                            )}
                                                                            {r.notes && (
                                                                                <span className="text-violet-800 bg-violet-100/70 px-2 py-0.5 rounded">
                                                                                    หมายเหตุ: {r.notes}
                                                                                </span>
                                                                            )}
                                                                            {isCancelled && r.cancelReason && (
                                                                                <span className="text-red-700 bg-red-50 border border-red-100 px-2 py-0.5 rounded">
                                                                                    เหตุผลยกเลิก: {r.cancelReason}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <a
                                                                            href={`/stock-withdrawals/${r.id}`}
                                                                            target="_blank"
                                                                            rel="noreferrer"
                                                                            className="font-medium text-violet-600 hover:text-violet-800 hover:underline shrink-0"
                                                                        >
                                                                            เปิดดูใบเบิกเต็ม ↗
                                                                        </a>
                                                                    </div>
                                                                    {itemsList.length === 0 ? (
                                                                        <p className="text-xs text-gray-400 py-2 text-center">ไม่พบรายการสินค้าในบิลนี้</p>
                                                                    ) : (
                                                                        <div className="overflow-x-auto">
                                                                            <table className="w-full text-xs">
                                                                                <thead>
                                                                                    <tr className="border-b border-gray-100 text-gray-400">
                                                                                        <th className="text-left py-1.5 pr-2">รหัส</th>
                                                                                        <th className="text-left py-1.5 px-2">สินค้า</th>
                                                                                        <th className="text-left py-1.5 px-2">คลังที่เบิก</th>
                                                                                        <th className="text-left py-1.5 px-2">หมายเหตุ</th>
                                                                                        <th className="text-right py-1.5 px-2">จำนวน</th>
                                                                                        <th className="text-right py-1.5 px-2">ต้นทุน/หน่วย</th>
                                                                                        <th className="text-right py-1.5 pl-2">รวมต้นทุน</th>
                                                                                    </tr>
                                                                                </thead>
                                                                                <tbody className="divide-y divide-gray-50">
                                                                                    {itemsList.map((item: any, iIdx: number) => (
                                                                                        <tr key={item.id || iIdx}>
                                                                                            <td className="py-1.5 pr-2 text-gray-400 font-mono whitespace-nowrap">
                                                                                                {item.product?.code || '-'}
                                                                                            </td>
                                                                                            <td className="py-1.5 px-2 font-medium text-gray-700">
                                                                                                {item.product?.name || '-'}
                                                                                            </td>
                                                                                            <td className="py-1.5 px-2 text-gray-500 whitespace-nowrap">
                                                                                                {item.warehouse?.name || '-'}
                                                                                            </td>
                                                                                            <td className="py-1.5 px-2 text-gray-400">
                                                                                                {item.notes || '-'}
                                                                                            </td>
                                                                                            <td className="py-1.5 px-2 text-right font-semibold text-gray-800 whitespace-nowrap">
                                                                                                {item.quantity} {item.product?.unit || 'ชิ้น'}
                                                                                            </td>
                                                                                            <td className="py-1.5 px-2 text-right text-gray-500 whitespace-nowrap">
                                                                                                {formatCurrency(Number(item.unitCost))}
                                                                                            </td>
                                                                                            <td className={`py-1.5 pl-2 text-right font-semibold whitespace-nowrap ${isCancelled ? 'line-through text-gray-400' : 'text-red-600'}`}>
                                                                                                {formatCurrency(Number(item.totalCost))}
                                                                                            </td>
                                                                                        </tr>
                                                                                    ))}
                                                                                </tbody>
                                                                            </table>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            {withdrawalsData.totalPages > 1 && (
                                <Pagination page={withdrawalPage} totalPages={withdrawalsData.totalPages} onPageChange={setWithdrawalPage} />
                            )}
                        </>
                    )}
                </div>
            )}

            {section === 'transfers' && (
                <TransfersReportSection dateFrom={dateFrom} dateTo={dateTo} />
            )}

            {section === 'returns' && returnsData && (
                <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 space-y-4">
                    {/* Summary Header & Stats */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="bg-gradient-to-br from-amber-500 to-orange-600 rounded-xl p-4 text-white shadow-sm">
                            <p className="text-amber-100 text-xs font-medium">รายการใบคืนทั้งหมด</p>
                            <p className="text-2xl font-bold mt-1">{returnsData.total.toLocaleString()} <span className="text-sm font-normal text-amber-100">ใบ</span></p>
                        </div>
                        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                            <p className="text-gray-400 text-xs font-medium">จำนวนสินค้าคืนรวม</p>
                            <p className="text-xl font-bold text-gray-800 mt-1">{returnsData.totalQty.toLocaleString()} <span className="text-sm font-normal text-gray-500">ชิ้น</span></p>
                        </div>
                        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                            <p className="text-gray-400 text-xs font-medium">มูลค่ารวมรับคืน</p>
                            <p className="text-xl font-bold text-rose-600 mt-1">{formatCurrency(returnsData.totalAmount)}</p>
                        </div>
                    </div>

                    {/* Search Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <div className="flex items-center gap-2 flex-1 max-w-md">
                            <div className="relative flex-1">
                                <input
                                    type="text"
                                    value={returnsSearchInput}
                                    onChange={e => setReturnsSearchInput(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === 'Enter') {
                                            setReturnsSearch(returnsSearchInput);
                                            setReturnsPage(1);
                                        }
                                    }}
                                    placeholder="🔍 ค้นหาเลขที่ใบคืน, เลขบิลขาย, ลูกค้า, สินค้า..."
                                    className="w-full pl-3 pr-8 py-1.5 text-xs rounded-lg border border-gray-200 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                                />
                                {returnsSearchInput && (
                                    <button
                                        onClick={() => {
                                            setReturnsSearchInput('');
                                            setReturnsSearch('');
                                            setReturnsPage(1);
                                        }}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
                                    >
                                        ✕
                                    </button>
                                )}
                            </div>
                            <button
                                onClick={() => {
                                    setReturnsSearch(returnsSearchInput);
                                    setReturnsPage(1);
                                }}
                                className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-medium rounded-lg hover:bg-emerald-700 transition-colors shrink-0"
                            >
                                ค้นหา
                            </button>
                        </div>
                        <span className="text-xs text-gray-500">
                            พบ {returnsData.total} รายการ (หน้า {returnsPage}/{returnsData.totalPages})
                        </span>
                    </div>

                    {/* Table */}
                    {returnsData.records.length === 0 ? (
                        <p className="text-gray-400 text-sm text-center py-8">ไม่พบรายการคืนสินค้าในช่วงเวลานี้</p>
                    ) : (
                        <>
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="text-xs text-gray-500 border-b border-gray-200 bg-gray-50">
                                            <th className="text-left py-2 px-3 font-medium">วันที่</th>
                                            <th className="text-left py-2 px-3 font-medium">เลขที่ใบคืน</th>
                                            <th className="text-left py-2 px-3 font-medium">เลขอ้างอิงบิลขาย</th>
                                            <th className="text-left py-2 px-3 font-medium">ลูกค้า</th>
                                            <th className="text-left py-2 px-3 font-medium">รายการสินค้าที่คืน</th>
                                            <th className="text-right py-2 px-3 font-medium">จำนวนชิ้น</th>
                                            <th className="text-right py-2 px-3 font-medium">ยอดเงินคืน</th>
                                            <th className="text-left py-2 px-3 font-medium">ผู้บันทึก</th>
                                            <th className="text-center py-2 px-3 font-medium">รายละเอียด</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {returnsData.records.map((r, idx) => {
                                            const isExpanded = expandedReturnId === r.id;
                                            const totalQty = r.items.reduce((s: number, i: any) => s + i.quantity, 0);
                                            return (
                                                <React.Fragment key={r.id || idx}>
                                                    <tr className="hover:bg-amber-50/40 transition-colors">
                                                        <td className="py-2.5 px-3 text-xs text-gray-500 whitespace-nowrap">
                                                            {new Date(r.createdAt).toLocaleString('th-TH')}
                                                        </td>
                                                        <td className="py-2.5 px-3 font-medium text-amber-700 whitespace-nowrap">
                                                            {r.returnNumber}
                                                        </td>
                                                        <td className="py-2.5 px-3 whitespace-nowrap">
                                                            {r.sale ? (
                                                                <a
                                                                    href={`/sales/${r.sale.id}`}
                                                                    target="_blank"
                                                                    rel="noreferrer"
                                                                    className="font-medium text-emerald-600 hover:text-emerald-800 hover:underline"
                                                                    title="คลิกเพื่อดูบิลขาย"
                                                                >
                                                                    {r.sale.saleNumber} ↗
                                                                </a>
                                                            ) : (
                                                                <span className="text-gray-400">-</span>
                                                            )}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-gray-700">
                                                            {r.sale?.customer?.name || <span className="text-gray-400">ลูกค้าทั่วไป</span>}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-xs text-gray-600 max-w-xs truncate" title={r.items.map((i: any) => `${i.product.name} (x${i.quantity})`).join(', ')}>
                                                            {r.items.map((i: any) => `${i.product.name} (x${i.quantity})`).join(', ')}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right text-gray-600 font-medium whitespace-nowrap">
                                                            {totalQty.toLocaleString()}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-bold text-rose-600 whitespace-nowrap">
                                                            {formatCurrency(Number(r.totalAmount))}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-xs text-gray-500 whitespace-nowrap">
                                                            {r.createdBy?.name || '-'}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                                            <button
                                                                onClick={() => setExpandedReturnId(isExpanded ? null : r.id)}
                                                                className="px-2 py-1 text-xs text-amber-700 bg-amber-50 hover:bg-amber-100 rounded border border-amber-200 transition-colors cursor-pointer"
                                                            >
                                                                {isExpanded ? '▲ ย่อ' : '▼ สินค้า'}
                                                            </button>
                                                        </td>
                                                    </tr>
                                                    {isExpanded && (
                                                        <tr className="bg-amber-50/20">
                                                            <td colSpan={9} className="p-3 pl-8">
                                                                <div className="bg-white rounded-lg border border-amber-200/60 p-3 shadow-xs space-y-2">
                                                                    <div className="flex items-center justify-between text-xs text-gray-500">
                                                                        <span className="font-semibold text-gray-700">
                                                                            📦 รายการสินค้าที่รับคืน (ใบคืน {r.returnNumber})
                                                                        </span>
                                                                        {r.reason && (
                                                                            <span className="text-amber-800 bg-amber-100/70 px-2 py-0.5 rounded">
                                                                                เหตุผล: {r.reason}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <table className="w-full text-xs">
                                                                        <thead>
                                                                            <tr className="border-b border-gray-100 text-gray-400">
                                                                                <th className="text-left py-1">รหัส</th>
                                                                                <th className="text-left py-1">สินค้า</th>
                                                                                <th className="text-left py-1">คลังที่รับคืน</th>
                                                                                <th className="text-right py-1">จำนวน</th>
                                                                                <th className="text-right py-1">ราคา/หน่วย</th>
                                                                                <th className="text-right py-1">รวม</th>
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody className="divide-y divide-gray-50">
                                                                            {r.items.map((item: any, iIdx: number) => (
                                                                                <tr key={iIdx}>
                                                                                    <td className="py-1 text-gray-400 font-mono">{item.product.code}</td>
                                                                                    <td className="py-1 font-medium text-gray-700">{item.product.name}</td>
                                                                                    <td className="py-1 text-gray-500">{item.warehouse?.name || '-'}</td>
                                                                                    <td className="py-1 text-right font-semibold text-gray-800">
                                                                                        {item.quantity} {item.product.unit || 'ชิ้น'}
                                                                                    </td>
                                                                                    <td className="py-1 text-right text-gray-500">{formatCurrency(Number(item.unitPrice))}</td>
                                                                                    <td className="py-1 text-right font-semibold text-rose-600">{formatCurrency(Number(item.totalPrice))}</td>
                                                                                </tr>
                                                                            ))}
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            {returnsData.totalPages > 1 && (
                                <Pagination page={returnsPage} totalPages={returnsData.totalPages} onPageChange={setReturnsPage} />
                            )}
                        </>
                    )}
                </div>
            )}
        </div>
    );
}

// ==================== FINANCIAL TAB ====================
function FinancialTab({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
    const [section, setSection] = useState<'pnl' | 'pnl-bill' | 'pnl-item' | 'cashflow'>('pnl');
    const [cashData, setCashData] = useState<Awaited<ReturnType<typeof getCashFlowReport>> | null>(null);
    const [pnlData, setPnlData] = useState<Awaited<ReturnType<typeof getPnLReport>> | null>(null);
    const [pnlDetail, setPnlDetail] = useState<Awaited<ReturnType<typeof getPnLDetail>> | null>(null);
    const [loading, setLoading] = useState(true);
    const [arSearch, setArSearch] = useState('');
    const [arDueFilter, setArDueFilter] = useState<'all' | 'overdue' | 'upcoming'>('all');
    const [arView, setArView] = useState<'bills' | 'customers' | 'detail'>('bills');
    const [expandedCustomers, setExpandedCustomers] = useState<Set<string>>(new Set());
    const [arDetailRows, setArDetailRows] = useState<{ customer: string; saleNumber: string; dueDate: string | null; createdAt: string; productName: string; productCode: string; unit: string; quantity: number; unitPrice: number; total: number }[]>([]);
    const [loadingArDetail, setLoadingArDetail] = useState(false);
    const [arDetailPage, setArDetailPage] = useState(1);
    const AR_DETAIL_PER_PAGE = 20;
    const [pnlBillSearch, setPnlBillSearch] = useState('');
    const [pnlBillPage, setPnlBillPage] = useState(1);
    const [pnlItemSearch, setPnlItemSearch] = useState('');
    const [pnlItemPage, setPnlItemPage] = useState(1);
    const PNL_PAGE_SIZE = 15;

    const loadArDetail = useCallback(async () => {
        if (!cashData) return;
        setLoadingArDetail(true);
        setArDetailPage(1);
        try {
            const saleIds = cashData.ar.byCustomer.flatMap(c => c.items.map(i => i.saleId));
            const rows = await getArProductDetails(saleIds);
            setArDetailRows(rows);
        } catch {
            setArDetailRows([]);
        }
        setLoadingArDetail(false);
    }, [cashData]);

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            if (section === 'cashflow') { const d = await getCashFlowReport(dateFrom, dateTo); setCashData(JSON.parse(JSON.stringify(d))); }
            else if (section === 'pnl') { const d = await getPnLReport(dateFrom, dateTo); setPnlData(JSON.parse(JSON.stringify(d))); }
            else { const d = await getPnLDetail(dateFrom, dateTo); setPnlDetail(JSON.parse(JSON.stringify(d))); }
        } catch (e) { console.error(e); }
        setLoading(false);
    }, [section, dateFrom, dateTo]);

    useEffect(() => { loadData(); }, [loadData]);

    const handleExportPnl = () => {
        if (!pnlData) return;
        const rows = [
            ...(pnlData.salesVatAmount > 0
                ? [
                      { 'รายการ': 'ยอดขายรวม VAT', 'จำนวน': pnlData.grossSalesInclVat },
                      { 'รายการ': 'หัก ภาษีขาย VAT (ไม่นำมาคิดกำไร)', 'จำนวน': -pnlData.salesVatAmount },
                  ]
                : []),
            { 'รายการ': pnlData.salesVatAmount > 0 ? 'รายได้จากการขายสุทธิ (ก่อน VAT)' : 'รายได้จากการขาย', 'จำนวน': pnlData.revenue },
            { 'รายการ': 'ต้นทุนขาย (COGS)', 'จำนวน': -pnlData.cogs },
            { 'รายการ': 'กำไรขั้นต้น', 'จำนวน': pnlData.grossProfit },
            ...pnlData.expenseByCategory.map(e => ({ 'รายการ': `ค่าใช้จ่าย: ${e.category}`, 'จำนวน': -e.amount })),
            { 'รายการ': 'ค่าใช้จ่ายรวม', 'จำนวน': -pnlData.expenses },
            { 'รายการ': 'ต้นทุนสินค้าที่เบิก', 'จำนวน': -pnlData.withdrawalCost },
            { 'รายการ': 'กำไรสุทธิ', 'จำนวน': pnlData.netProfit },
            ...(pnlData.factoryReturnCost > 0 ? [{ 'รายการ': 'มูลค่าส่งเคลมโรงงาน (ไม่นำมาคิดกำไร/ขาดทุน)', 'จำนวน': pnlData.factoryReturnCost }] : []),
            ...(pnlData.branchTransferOutCost > 0 ? [{ 'รายการ': 'มูลค่าต้นทุนโอนออกต่างสาขา (ไม่นำมาคิดกำไร/ขาดทุน)', 'จำนวน': -pnlData.branchTransferOutCost }] : []),
            ...(pnlData.branchTransferInCost > 0 ? [{ 'รายการ': 'มูลค่าต้นทุนรับโอนเข้าจากสาขาอื่น (ไม่นำมาคิดกำไร/ขาดทุน)', 'จำนวน': pnlData.branchTransferInCost }] : []),
        ];
        exportToExcel(rows, `PnL_${dateFrom || 'all'}_${dateTo || 'all'}`);
    };

    const handleExportPnlBill = () => {
        if (!pnlDetail) return;
        const q = pnlBillSearch.toLowerCase().trim();
        const filtered = q ? pnlDetail.byBill.filter(b => b.saleNumber.toLowerCase().includes(q) || b.customer.toLowerCase().includes(q) || (b.createdByName || '').toLowerCase().includes(q)) : pnlDetail.byBill;
        exportToExcel(filtered.map(b => ({
            'เลขที่บิล': b.saleNumber, 'ลูกค้า': b.customer, 'ผู้ทำรายการ': b.createdByName || '-', 'วันที่': formatDate(b.createdAt),
            'รายการ': b.itemCount, 'ยอดขาย (ไม่รวม VAT)': b.revenue, 'ภาษีขาย VAT': b.vatAmount || 0, 'ต้นทุน': b.cogs,
            'กำไร': b.profit, 'Margin%': Math.round(b.margin * 100) / 100,
        })), `PnL_รายบิล_${dateFrom || 'all'}_${dateTo || 'all'}`);
    };

    const handleExportPnlItem = () => {
        if (!pnlDetail) return;
        const q = pnlItemSearch.toLowerCase().trim();
        const filtered = q ? pnlDetail.byItem.filter(i => i.saleNumber.toLowerCase().includes(q) || i.customer.toLowerCase().includes(q) || i.productName.toLowerCase().includes(q) || i.productCode.toLowerCase().includes(q) || (i.createdByName || '').toLowerCase().includes(q)) : pnlDetail.byItem;
        exportToExcel(filtered.map(i => ({
            'เลขที่บิล': i.saleNumber, 'ลูกค้า': i.customer, 'ผู้ทำรายการ': i.createdByName || '-', 'สินค้า': i.productName,
            'รหัส': i.productCode, 'จำนวน': i.quantity, 'ราคาขาย': i.unitPrice,
            'ต้นทุน/หน่วย': i.unitCost, 'ยอดขาย': i.revenue, 'ต้นทุน': i.cogs,
            'กำไร': i.profit, 'Margin%': Math.round(i.margin * 100) / 100,
        })), `PnL_รายสินค้า_${dateFrom || 'all'}_${dateTo || 'all'}`);
    };

    const handleExportCashFlow = () => {
        if (!cashData) return;
        const rows = [
            { 'ประเภท': 'เงินสด', 'จำนวน': cashData.cashFlow.cash },
            { 'ประเภท': 'โอน', 'จำนวน': cashData.cashFlow.transfer },
            { 'ประเภท': 'เช็ค', 'จำนวน': cashData.cashFlow.cheque || 0 },
            { 'ประเภท': 'เครดิตค้างจ่าย', 'จำนวน': cashData.cashFlow.credit },
            { 'ประเภท': 'รวม', 'จำนวน': cashData.cashFlow.total },
        ];
        exportToExcel(rows, `CashFlow_${dateFrom || 'all'}_${dateTo || 'all'}`);
    };

    const handleExportAR = () => {
        if (!cashData) return;
        const aq = arSearch.toLowerCase().trim();
        const filterItem = (item: { dueDate?: string | null; saleNumber: string }, customer: string) => {
            if (aq && !customer.toLowerCase().includes(aq) && !item.saleNumber.toLowerCase().includes(aq)) return false;
            if (arDueFilter === 'overdue' && (!item.dueDate || new Date(item.dueDate) >= new Date())) return false;
            if (arDueFilter === 'upcoming' && (!item.dueDate || new Date(item.dueDate) < new Date())) return false;
            return true;
        };
        const rows: Record<string, unknown>[] = [];
        for (const cust of cashData.ar.byCustomer) {
            for (const item of cust.items) {
                if (!filterItem(item, cust.customer)) continue;
                rows.push({ 'ลูกค้า': cust.customer, 'เลขที่': item.saleNumber, 'ยอดเครดิต': item.amount, 'ชำระแล้ว': item.paidAmount, 'คงเหลือ': item.remainingAmount, 'กำหนดชำระ': item.dueDate ? new Date(item.dueDate).toLocaleDateString('th-TH') : '-' });
            }
        }
        exportToExcel(rows, `ลูกหนี้_AR_${dateFrom || 'all'}_${dateTo || 'all'}`);
    };

    return (
        <div className="space-y-4">
            <div className="flex gap-2 flex-wrap">
                {[
                    { key: 'pnl' as const, label: '📊 สรุป P&L' },
                    { key: 'pnl-bill' as const, label: '🧾 กำไรรายบิล' },
                    { key: 'pnl-item' as const, label: '📦 กำไรรายสินค้า' },
                    { key: 'cashflow' as const, label: '💵 Cash Flow & ลูกหนี้' },
                ].map(s => (
                    <button key={s.key} onClick={() => setSection(s.key)}
                        className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all whitespace-nowrap ${section === s.key ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}
                    >{s.label}</button>
                ))}
            </div>

            {loading ? <LoadingSpinner /> : (
                <>
                    {section === 'pnl' && pnlData && (
                        <div className="space-y-4">
                            <div className="flex justify-end"><ExportButton onClick={handleExportPnl} /></div>
                            <div className={`rounded-xl p-5 ${pnlData.netProfit >= 0 ? 'bg-gradient-to-br from-emerald-500 to-teal-600' : 'bg-gradient-to-br from-red-500 to-orange-600'} text-white`}>
                                <p className="text-white/70 text-xs">กำไรสุทธิ</p>
                                <p className="text-3xl font-bold mt-1">{formatCurrency(pnlData.netProfit)}</p>
                                <p className="text-white/70 text-xs mt-1">Margin {pnlData.netMargin.toFixed(1)}%</p>
                            </div>
                            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 space-y-3">
                                {pnlData.salesVatAmount > 0 && (
                                    <>
                                        <Row label="ยอดขายรวม VAT (ยอดรับชำระจริง)" value={formatCurrency(pnlData.grossSalesInclVat)} color="text-gray-600" />
                                        <Row label="หัก ภาษีขาย VAT (ไม่นำมาคิดกำไร)" value={`-${formatCurrency(pnlData.salesVatAmount)}`} color="text-indigo-600" />
                                    </>
                                )}
                                <Row label={pnlData.salesVatAmount > 0 ? 'รายได้จากการขายสุทธิ (ก่อน VAT)' : 'รายได้จากการขาย'} value={`+${formatCurrency(pnlData.revenue)}`} color="text-emerald-600" />
                                <Row label="ต้นทุนขาย (COGS)" value={`-${formatCurrency(pnlData.cogs)}`} color="text-red-600" />
                                <Row label="กำไรขั้นต้น" value={formatCurrency(pnlData.grossProfit)} bold sub={`${pnlData.grossMargin.toFixed(1)}%`} />
                                <Row label="ค่าใช้จ่าย" value={`-${formatCurrency(pnlData.expenses)}`} color="text-red-600" />
                                <Row label="ต้นทุนสินค้าที่เบิก" value={`-${formatCurrency(pnlData.withdrawalCost)}`} color="text-red-600" />
                                <div className={`flex justify-between items-center py-2 px-2 rounded-lg ${pnlData.netProfit >= 0 ? 'bg-emerald-50' : 'bg-red-50'}`}>
                                    <span className="text-sm font-bold text-gray-800">กำไรสุทธิ</span>
                                    <span className={`text-sm font-bold ${pnlData.netProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatCurrency(pnlData.netProfit)}</span>
                                </div>
                                {(pnlData.factoryReturnCost > 0 || pnlData.branchTransferOutCost > 0 || pnlData.branchTransferInCost > 0) && (
                                    <div className="mt-3 pt-3 border-t border-gray-100 space-y-1.5">
                                        {pnlData.factoryReturnCost > 0 && (
                                            <Row label="ℹ️ มูลค่าส่งเคลม (ไม่หักกำไร)" value={formatCurrency(pnlData.factoryReturnCost)} color="text-gray-500" />
                                        )}
                                        {pnlData.branchTransferOutCost > 0 && (
                                            <Row label="ℹ️ มูลค่าต้นทุนโอนออกต่างสาขา (ไม่หักกำไร/ขาดทุน)" value={`-${formatCurrency(pnlData.branchTransferOutCost)}`} color="text-indigo-600" />
                                        )}
                                        {pnlData.branchTransferInCost > 0 && (
                                            <Row label="ℹ️ มูลค่าต้นทุนรับโอนเข้าต่างสาขา (ไม่คิดเป็นรายได้)" value={`+${formatCurrency(pnlData.branchTransferInCost)}`} color="text-teal-600" />
                                        )}
                                    </div>
                                )}
                            </div>
                            {pnlData.expenseByCategory.length > 0 && (
                                <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                    <h3 className="font-semibold text-gray-800 text-sm mb-3">💸 ค่าใช้จ่ายแยกหมวด</h3>
                                    {pnlData.expenseByCategory.map((e, i) => (
                                        <div key={i} className="flex justify-between items-center py-1">
                                            <span className="text-sm text-gray-600">{e.category}</span>
                                            <span className="text-sm font-medium text-gray-800">{formatCurrency(e.amount)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {section === 'pnl-bill' && pnlDetail && (() => {
                        const q = pnlBillSearch.toLowerCase().trim();
                        const filtered = q ? pnlDetail.byBill.filter(b => b.saleNumber.toLowerCase().includes(q) || b.customer.toLowerCase().includes(q) || (b.createdByName || '').toLowerCase().includes(q)) : pnlDetail.byBill;
                        const totalPages = Math.ceil(filtered.length / PNL_PAGE_SIZE);
                        const paged = filtered.slice((pnlBillPage - 1) * PNL_PAGE_SIZE, pnlBillPage * PNL_PAGE_SIZE);
                        const totalRevenue = filtered.reduce((s, b) => s + b.revenue, 0);
                        const totalProfit = filtered.reduce((s, b) => s + b.profit, 0);
                        const totalCogs = filtered.reduce((s, b) => s + b.cogs, 0);
                        return (
                            <div className="space-y-4">
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                        <p className="text-gray-400 text-xs">จำนวนบิล</p>
                                        <p className="text-lg font-bold text-gray-800 mt-1">{filtered.length} บิล</p>
                                    </div>
                                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                        <p className="text-gray-400 text-xs">ยอดขายรวม</p>
                                        <p className="text-lg font-bold text-emerald-600 mt-1">{formatCurrency(totalRevenue)}</p>
                                    </div>
                                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                        <p className="text-gray-400 text-xs">ต้นทุนรวม</p>
                                        <p className="text-lg font-bold text-gray-800 mt-1">{formatCurrency(totalCogs)}</p>
                                    </div>
                                    <div className={`bg-white rounded-xl border shadow-sm p-4 ${totalProfit >= 0 ? 'border-emerald-100' : 'border-red-100'}`}>
                                        <p className="text-gray-400 text-xs">กำไรรวม</p>
                                        <p className={`text-lg font-bold mt-1 ${totalProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatCurrency(totalProfit)}</p>
                                    </div>
                                </div>
                                <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                    <div className="flex items-center gap-3 mb-3">
                                        <div className="flex-1">
                                            <input type="text" value={pnlBillSearch}
                                                onChange={e => { setPnlBillSearch(e.target.value); setPnlBillPage(1); }}
                                                placeholder="🔍 ค้นหาเลขที่บิล / ลูกค้า..."
                                                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400" />
                                        </div>
                                        <ExportButton onClick={handleExportPnlBill} label="Export" />
                                    </div>
                                    {filtered.length === 0 ? <p className="text-gray-400 text-sm text-center py-4">ไม่พบข้อมูล</p> : (
                                        <>
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-sm">
                                                    <thead><tr className="text-xs text-gray-500 border-b border-gray-200 bg-gray-50">
                                                        <th className="text-left py-2 px-2 font-medium">เลขที่บิล</th>
                                                        <th className="text-left py-2 px-2 font-medium">ลูกค้า</th>
                                                        <th className="text-left py-2 px-2 font-medium">ผู้ทำรายการ</th>
                                                        <th className="text-left py-2 px-2 font-medium">วันที่</th>
                                                        <th className="text-right py-2 px-2 font-medium">รายการ</th>
                                                        <th className="text-right py-2 px-2 font-medium">ยอดขาย</th>
                                                        <th className="text-right py-2 px-2 font-medium">ต้นทุน</th>
                                                        <th className="text-right py-2 px-2 font-medium">กำไร</th>
                                                        <th className="text-right py-2 px-2 font-medium">Margin</th>
                                                    </tr></thead>
                                                    <tbody>
                                                        {paged.map((b, i) => (
                                                            <tr key={i} className="border-b border-gray-50 hover:bg-gray-50">
                                                                <td className="py-1.5 px-2 text-blue-600 font-medium">{b.saleNumber}</td>
                                                                <td className="py-1.5 px-2 text-gray-700">{b.customer}</td>
                                                                <td className="py-1.5 px-2 text-gray-500 text-xs">{b.createdByName || '-'}</td>
                                                                <td className="py-1.5 px-2 text-gray-400 text-xs">{formatDate(b.createdAt)}</td>
                                                                <td className="py-1.5 px-2 text-right text-gray-500">{b.itemCount}</td>
                                                                <td className="py-1.5 px-2 text-right text-emerald-600 font-medium">
                                                                    {formatCurrency(b.revenue)}
                                                                    {(b.vatAmount || 0) > 0 && (
                                                                        <div className="text-[10px] text-indigo-500 font-normal">
                                                                            +VAT {formatCurrency(b.vatAmount)}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td className="py-1.5 px-2 text-right text-gray-500">{formatCurrency(b.cogs)}</td>
                                                                <td className={`py-1.5 px-2 text-right font-semibold ${b.profit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatCurrency(b.profit)}</td>
                                                                <td className={`py-1.5 px-2 text-right text-xs ${b.margin >= 20 ? 'text-emerald-600' : b.margin >= 0 ? 'text-orange-500' : 'text-red-600'}`}>{b.margin.toFixed(1)}%</td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                            <Pagination page={pnlBillPage} totalPages={totalPages} onPageChange={setPnlBillPage} />
                                        </>
                                    )}
                                </div>
                            </div>
                        );
                    })()}

                    {section === 'pnl-item' && pnlDetail && (() => {
                        const q = pnlItemSearch.toLowerCase().trim();
                        const filtered = q ? pnlDetail.byItem.filter(i => i.saleNumber.toLowerCase().includes(q) || i.customer.toLowerCase().includes(q) || i.productName.toLowerCase().includes(q) || i.productCode.toLowerCase().includes(q) || (i.createdByName || '').toLowerCase().includes(q)) : pnlDetail.byItem;
                        const totalPages = Math.ceil(filtered.length / PNL_PAGE_SIZE);
                        const paged = filtered.slice((pnlItemPage - 1) * PNL_PAGE_SIZE, pnlItemPage * PNL_PAGE_SIZE);
                        const totalRevenue = filtered.reduce((s, i) => s + i.revenue, 0);
                        const totalProfit = filtered.reduce((s, i) => s + i.profit, 0);
                        const totalCogs = filtered.reduce((s, i) => s + i.cogs, 0);
                        return (
                            <div className="space-y-4">
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                        <p className="text-gray-400 text-xs">รายการทั้งหมด</p>
                                        <p className="text-lg font-bold text-gray-800 mt-1">{filtered.length} รายการ</p>
                                    </div>
                                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                        <p className="text-gray-400 text-xs">ยอดขายรวม</p>
                                        <p className="text-lg font-bold text-emerald-600 mt-1">{formatCurrency(totalRevenue)}</p>
                                    </div>
                                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                        <p className="text-gray-400 text-xs">ต้นทุนรวม</p>
                                        <p className="text-lg font-bold text-gray-800 mt-1">{formatCurrency(totalCogs)}</p>
                                    </div>
                                    <div className={`bg-white rounded-xl border shadow-sm p-4 ${totalProfit >= 0 ? 'border-emerald-100' : 'border-red-100'}`}>
                                        <p className="text-gray-400 text-xs">กำไรรวม</p>
                                        <p className={`text-lg font-bold mt-1 ${totalProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatCurrency(totalProfit)}</p>
                                    </div>
                                </div>
                                <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                    <div className="flex items-center gap-3 mb-3">
                                        <div className="flex-1">
                                            <input type="text" value={pnlItemSearch}
                                                onChange={e => { setPnlItemSearch(e.target.value); setPnlItemPage(1); }}
                                                placeholder="🔍 ค้นหาบิล / ลูกค้า / สินค้า..."
                                                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400" />
                                        </div>
                                        <ExportButton onClick={handleExportPnlItem} label="Export" />
                                    </div>
                                    {filtered.length === 0 ? <p className="text-gray-400 text-sm text-center py-4">ไม่พบข้อมูล</p> : (
                                        <>
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-sm">
                                                    <thead><tr className="text-xs text-gray-500 border-b border-gray-200 bg-gray-50">
                                                        <th className="text-left py-2 px-2 font-medium">เลขที่บิล</th>
                                                        <th className="text-left py-2 px-2 font-medium">วันที่ขาย</th>
                                                        <th className="text-left py-2 px-2 font-medium">ลูกค้า</th>
                                                        <th className="text-left py-2 px-2 font-medium">ผู้ทำรายการ</th>
                                                        <th className="text-left py-2 px-2 font-medium">สินค้า</th>
                                                        <th className="text-left py-2 px-2 font-medium">รหัส</th>
                                                        <th className="text-right py-2 px-2 font-medium">จำนวน</th>
                                                        <th className="text-right py-2 px-2 font-medium">ราคาขาย</th>
                                                        <th className="text-right py-2 px-2 font-medium">ต้นทุน/หน่วย</th>
                                                        <th className="text-right py-2 px-2 font-medium">ยอดขาย</th>
                                                        <th className="text-right py-2 px-2 font-medium">ต้นทุน</th>
                                                        <th className="text-right py-2 px-2 font-medium">กำไร</th>
                                                        <th className="text-right py-2 px-2 font-medium">Margin</th>
                                                    </tr></thead>
                                                    <tbody>
                                                        {paged.map((item, i) => (
                                                            <tr key={i} className="border-b border-gray-50 hover:bg-gray-50">
                                                                <td className="py-1.5 px-2 text-blue-600 font-medium">{item.saleNumber}</td>
                                                                <td className="py-1.5 px-2 text-gray-400 text-xs">{formatDate(item.createdAt)}</td>
                                                                <td className="py-1.5 px-2 text-gray-700">{item.customer}</td>
                                                                <td className="py-1.5 px-2 text-gray-500 text-xs">{item.createdByName || '-'}</td>
                                                                <td className="py-1.5 px-2 text-gray-700 font-medium">{item.productName}</td>
                                                                <td className="py-1.5 px-2 text-gray-400">{item.productCode}</td>
                                                                <td className="py-1.5 px-2 text-right text-gray-700">{item.quantity}</td>
                                                                <td className="py-1.5 px-2 text-right text-gray-500">{formatCurrency(item.unitPrice)}</td>
                                                                <td className="py-1.5 px-2 text-right text-gray-400">{formatCurrency(item.unitCost)}</td>
                                                                <td className="py-1.5 px-2 text-right text-emerald-600 font-medium">{formatCurrency(item.revenue)}</td>
                                                                <td className="py-1.5 px-2 text-right text-gray-500">{formatCurrency(item.cogs)}</td>
                                                                <td className={`py-1.5 px-2 text-right font-semibold ${item.profit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatCurrency(item.profit)}</td>
                                                                <td className={`py-1.5 px-2 text-right text-xs ${item.margin >= 20 ? 'text-emerald-600' : item.margin >= 0 ? 'text-orange-500' : 'text-red-600'}`}>{item.margin.toFixed(1)}%</td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                            <Pagination page={pnlItemPage} totalPages={totalPages} onPageChange={setPnlItemPage} />
                                        </>
                                    )}
                                </div>
                            </div>
                        );
                    })()}

                    {section === 'cashflow' && cashData && (
                        <div className="space-y-4">
                            <div className="flex justify-end gap-2">
                                <ExportButton onClick={handleExportCashFlow} label="Export Cash Flow" />
                                <ExportButton onClick={handleExportAR} label="Export AR" />
                            </div>
                            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                <h3 className="font-semibold text-gray-800 text-sm mb-3">💵 Cash Flow</h3>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
                                    <div className="bg-emerald-50 rounded-lg p-3 text-center">
                                        <p className="text-xs text-gray-500">เงินสด</p>
                                        <p className="text-sm font-bold text-emerald-600">{formatCurrency(cashData.cashFlow.cash)}</p>
                                    </div>
                                    <div className="bg-blue-50 rounded-lg p-3 text-center">
                                        <p className="text-xs text-gray-500">โอน</p>
                                        <p className="text-sm font-bold text-blue-600">{formatCurrency(cashData.cashFlow.transfer)}</p>
                                    </div>
                                    <div className="bg-purple-50 rounded-lg p-3 text-center">
                                        <p className="text-xs text-gray-500">เช็ค</p>
                                        <p className="text-sm font-bold text-purple-600">{formatCurrency(cashData.cashFlow.cheque || 0)}</p>
                                    </div>
                                    <div className="bg-red-50 rounded-lg p-3 text-center">
                                        <p className="text-xs text-gray-500">เครดิตค้างจ่าย</p>
                                        <p className="text-sm font-bold text-red-600">{formatCurrency(cashData.cashFlow.credit)}</p>
                                    </div>
                                </div>
                                <div className="flex justify-between items-center pt-2 border-t border-gray-100">
                                    <span className="text-sm font-medium text-gray-600">ยอดรวม</span>
                                    <span className="text-lg font-bold text-gray-800">{formatCurrency(cashData.cashFlow.total)}</span>
                                </div>
                            </div>

                            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                                <div className="flex items-center justify-between mb-3">
                                    <h3 className="font-semibold text-gray-800 text-sm">📋 ลูกหนี้ค้างชำระ (AR)</h3>
                                    <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5">
                                        <button onClick={() => setArView('bills')} className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all ${arView === 'bills' ? 'bg-white shadow-sm text-gray-800' : 'text-gray-500 hover:text-gray-700'}`}>📋 รายบิล</button>
                                        <button onClick={() => setArView('customers')} className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all ${arView === 'customers' ? 'bg-white shadow-sm text-gray-800' : 'text-gray-500 hover:text-gray-700'}`}>👥 ตามลูกค้า</button>
                                        <button onClick={() => { setArView('detail'); loadArDetail(); }} className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all ${arView === 'detail' ? 'bg-white shadow-sm text-gray-800' : 'text-gray-500 hover:text-gray-700'}`}>📝 รายละเอียด</button>
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                                    <AgingCard label="ยังไม่ถึงกำหนด" amount={cashData.ar.aging.current} bg="bg-gray-50" color="text-gray-800" />
                                    <AgingCard label="เกิน 30 วัน" amount={cashData.ar.aging.days30} bg="bg-yellow-50" color="text-yellow-600" />
                                    <AgingCard label="เกิน 60 วัน" amount={cashData.ar.aging.days60} bg="bg-orange-50" color="text-orange-600" />
                                    <AgingCard label="เกิน 90 วัน" amount={cashData.ar.aging.days90Plus} bg="bg-red-50" color="text-red-600" />
                                </div>
                                {(() => {
                                    const aq = arSearch.toLowerCase().trim();
                                    const filterItem = (item: { dueDate?: string | null; saleNumber: string }, customer: string) => {
                                        if (aq && !customer.toLowerCase().includes(aq) && !item.saleNumber.toLowerCase().includes(aq)) return false;
                                        if (arDueFilter === 'overdue' && (!item.dueDate || new Date(item.dueDate) >= new Date())) return false;
                                        if (arDueFilter === 'upcoming' && (!item.dueDate || new Date(item.dueDate) < new Date())) return false;
                                        return true;
                                    };
                                    const allItems = cashData.ar.byCustomer.flatMap(c => c.items.filter(i => filterItem(i, c.customer)).map(i => ({ ...i, customer: c.customer })));
                                    const filteredByCustomer = cashData.ar.byCustomer.map(c => ({
                                        ...c,
                                        items: c.items.filter(i => filterItem(i, c.customer)),
                                    })).filter(c => c.items.length > 0);
                                    const toggleCustomer = (name: string) => {
                                        setExpandedCustomers(prev => {
                                            const next = new Set(prev);
                                            if (next.has(name)) next.delete(name); else next.add(name);
                                            return next;
                                        });
                                    };
                                    return (
                                        <>
                                            <div className="flex items-center gap-3 flex-wrap mb-3">
                                                <div className="flex-1 min-w-[180px]">
                                                    <input type="text" value={arSearch} onChange={e => setArSearch(e.target.value)}
                                                        placeholder="🔍 ค้นหาลูกค้า / เลขที่บิล..."
                                                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400" />
                                                </div>
                                                <select value={arDueFilter} onChange={e => setArDueFilter(e.target.value as 'all' | 'overdue' | 'upcoming')}
                                                    className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30">
                                                    <option value="all">📅 ทั้งหมด</option>
                                                    <option value="overdue">⚠️ เลยกำหนด</option>
                                                    <option value="upcoming">✅ ยังไม่ถึงกำหนด</option>
                                                </select>
                                                <p className="text-sm text-gray-500 shrink-0">{allItems.length} รายการ</p>
                                            </div>

                                            {arView === 'bills' ? (
                                                allItems.length === 0 ? (
                                                    <p className="text-sm text-gray-400 text-center py-3">ไม่พบข้อมูลที่ตรงกับเงื่อนไข</p>
                                                ) : (
                                                    <table className="w-full text-sm">
                                                        <thead><tr className="text-xs text-gray-500 border-b border-gray-200 bg-gray-50">
                                                            <th className="text-left py-2 px-3 font-medium">ลูกค้า</th>
                                                            <th className="text-left py-2 px-3 font-medium">เลขที่บิล</th>
                                                            <th className="text-right py-2 px-3 font-medium">ยอดเครดิต</th>
                                                            <th className="text-right py-2 px-3 font-medium">ชำระแล้ว</th>
                                                            <th className="text-right py-2 px-3 font-medium">คงเหลือ</th>
                                                            <th className="text-left py-2 px-3 font-medium">กำหนดชำระ</th>
                                                            <th className="text-left py-2 px-3 font-medium">วันที่ขาย</th>
                                                        </tr></thead>
                                                        <tbody>
                                                            {allItems.map((item, i) => {
                                                                const isOverdue = item.dueDate && new Date(item.dueDate) < new Date();
                                                                return (
                                                                    <tr key={i} className="border-b border-gray-50 hover:bg-gray-50">
                                                                        <td className="py-2 px-3 font-medium text-gray-800">{item.customer}</td>
                                                                        <td className="py-2 px-3 text-gray-600">{item.saleNumber}</td>
                                                                        <td className="py-2 px-3 text-right text-gray-500">{formatCurrency(item.amount)}</td>
                                                                        <td className="py-2 px-3 text-right text-emerald-600 font-medium">{formatCurrency(item.paidAmount)}</td>
                                                                        <td className="py-2 px-3 text-right font-bold text-orange-600">{formatCurrency(item.remainingAmount)}</td>
                                                                        <td className={`py-2 px-3 ${isOverdue ? 'text-red-600 font-medium' : 'text-gray-500'}`}>
                                                                            {item.dueDate ? formatDate(item.dueDate) : '-'}
                                                                            {isOverdue && <span className="ml-1 text-xs">⚠️</span>}
                                                                        </td>
                                                                        <td className="py-2 px-3 text-gray-400">{formatDate(item.createdAt)}</td>
                                                                    </tr>
                                                                );
                                                            })}
                                                        </tbody>
                                                    </table>
                                                )
                                            ) : arView === 'customers' ? (
                                                filteredByCustomer.length === 0 ? (
                                                    <p className="text-sm text-gray-400 text-center py-3">ไม่พบข้อมูลที่ตรงกับเงื่อนไข</p>
                                                ) : (
                                                    <table className="w-full text-sm">
                                                        <thead><tr className="text-xs text-gray-500 border-b border-gray-200 bg-gray-50">
                                                            <th className="text-left py-2 px-3 font-medium">ลูกค้า</th>
                                                            <th className="text-left py-2 px-3 font-medium">เลขที่บิล</th>
                                                            <th className="text-right py-2 px-3 font-medium">ยอดเครดิต</th>
                                                            <th className="text-right py-2 px-3 font-medium">ชำระแล้ว</th>
                                                            <th className="text-right py-2 px-3 font-medium">คงเหลือ</th>
                                                            <th className="text-left py-2 px-3 font-medium">กำหนดชำระ</th>
                                                            <th className="text-left py-2 px-3 font-medium">วันที่ขาย</th>
                                                        </tr></thead>
                                                        <tbody>
                                                            {filteredByCustomer.map(cust => {
                                                                const custRemaining = cust.items.reduce((s, i) => s + i.remainingAmount, 0);
                                                                const custPaid = cust.items.reduce((s, i) => s + i.paidAmount, 0);
                                                                const custTotal = cust.items.reduce((s, i) => s + i.amount, 0);
                                                                return (
                                                                    <React.Fragment key={cust.customer}>
                                                                        {cust.items.map((item, j) => {
                                                                            const isOverdue = item.dueDate && new Date(item.dueDate) < new Date();
                                                                            return (
                                                                                <tr key={j} className="border-b border-gray-50 hover:bg-gray-50">
                                                                                    {j === 0 && <td className="py-2 px-3 font-semibold text-gray-800 align-top" rowSpan={cust.items.length}>{cust.customer}</td>}
                                                                                    <td className="py-2 px-3 text-gray-600">{item.saleNumber}</td>
                                                                                    <td className="py-2 px-3 text-right text-gray-500">{formatCurrency(item.amount)}</td>
                                                                                    <td className="py-2 px-3 text-right text-emerald-600 font-medium">{formatCurrency(item.paidAmount)}</td>
                                                                                    <td className="py-2 px-3 text-right font-bold text-orange-600">{formatCurrency(item.remainingAmount)}</td>
                                                                                    <td className={`py-2 px-3 ${isOverdue ? 'text-red-600 font-medium' : 'text-gray-500'}`}>
                                                                                        {item.dueDate ? formatDate(item.dueDate) : '-'}
                                                                                        {isOverdue && <span className="ml-1 text-xs">⚠️</span>}
                                                                                    </td>
                                                                                    <td className="py-2 px-3 text-gray-400">{formatDate(item.createdAt)}</td>
                                                                                </tr>
                                                                            );
                                                                        })}
                                                                        <tr className="bg-gray-50 border-b-2 border-gray-200">
                                                                            <td colSpan={2} className="py-1.5 px-3 text-xs text-gray-500 font-medium">รวม {cust.customer} ({cust.items.length} บิล)</td>
                                                                            <td className="py-1.5 px-3 text-right text-sm text-gray-700 font-semibold">{formatCurrency(custTotal)}</td>
                                                                            <td className="py-1.5 px-3 text-right text-sm font-bold text-emerald-600">{formatCurrency(custPaid)}</td>
                                                                            <td className="py-1.5 px-3 text-right text-sm font-bold text-orange-600">{formatCurrency(custRemaining)}</td>
                                                                            <td colSpan={2}></td>
                                                                        </tr>
                                                                    </React.Fragment>
                                                                );
                                                            })}
                                                        </tbody>
                                                    </table>
                                                )
                                            ) : (
                                                loadingArDetail ? (
                                                    <p className="text-sm text-gray-400 text-center py-6">กำลังโหลดรายละเอียด...</p>
                                                ) : arDetailRows.length === 0 ? (
                                                    <p className="text-sm text-gray-400 text-center py-3">ไม่พบข้อมูล</p>
                                                ) : (() => {
                                                    const totalPages = Math.ceil(arDetailRows.length / AR_DETAIL_PER_PAGE);
                                                    const paged = arDetailRows.slice((arDetailPage - 1) * AR_DETAIL_PER_PAGE, arDetailPage * AR_DETAIL_PER_PAGE);
                                                    return (
                                                        <>
                                                            <div className="flex items-center justify-between mb-2 text-xs text-gray-500">
                                                                <span>ทั้งหมด {arDetailRows.length} รายการ</span>
                                                                <div className="flex items-center gap-2">
                                                                    <button disabled={arDetailPage <= 1} onClick={() => setArDetailPage(p => p - 1)}
                                                                        className="px-2 py-1 rounded border border-gray-200 disabled:opacity-30 hover:bg-gray-100">← ก่อนหน้า</button>
                                                                    <span className="font-medium">{arDetailPage} / {totalPages}</span>
                                                                    <button disabled={arDetailPage >= totalPages} onClick={() => setArDetailPage(p => p + 1)}
                                                                        className="px-2 py-1 rounded border border-gray-200 disabled:opacity-30 hover:bg-gray-100">ถัดไป →</button>
                                                                </div>
                                                            </div>
                                                            <table className="w-full text-sm">
                                                                <thead><tr className="text-xs text-gray-500 border-b border-gray-200 bg-gray-50">
                                                                    <th className="text-left py-2 px-2 font-medium">ลูกค้า</th>
                                                                    <th className="text-left py-2 px-2 font-medium">เลขที่บิล</th>
                                                                    <th className="text-left py-2 px-2 font-medium">สินค้า</th>
                                                                    <th className="text-left py-2 px-2 font-medium">รหัส</th>
                                                                    <th className="text-right py-2 px-2 font-medium">จำนวน</th>
                                                                    <th className="text-right py-2 px-2 font-medium">ราคา/หน่วย</th>
                                                                    <th className="text-right py-2 px-2 font-medium">รวม</th>
                                                                    <th className="text-left py-2 px-2 font-medium">กำหนดชำระ</th>
                                                                </tr></thead>
                                                                <tbody>
                                                                    {paged.map((row, i) => {
                                                                        const isOverdue = row.dueDate && new Date(row.dueDate) < new Date();
                                                                        return (
                                                                            <tr key={i} className="border-b border-gray-50 hover:bg-gray-50">
                                                                                <td className="py-1.5 px-2 font-medium text-gray-800">{row.customer}</td>
                                                                                <td className="py-1.5 px-2 text-blue-600 font-medium">{row.saleNumber}</td>
                                                                                <td className="py-1.5 px-2 text-gray-700">{row.productName}</td>
                                                                                <td className="py-1.5 px-2 text-gray-400">{row.productCode}</td>
                                                                                <td className="py-1.5 px-2 text-right text-gray-700">{row.quantity} {row.unit}</td>
                                                                                <td className="py-1.5 px-2 text-right text-gray-500">{formatCurrency(row.unitPrice)}</td>
                                                                                <td className="py-1.5 px-2 text-right font-medium text-gray-800">{formatCurrency(row.total)}</td>
                                                                                <td className={`py-1.5 px-2 ${isOverdue ? 'text-red-600 font-medium' : 'text-gray-400'}`}>
                                                                                    {row.dueDate ? formatDate(row.dueDate) : '-'}
                                                                                    {isOverdue && <span className="ml-1 text-xs">⚠️</span>}
                                                                                </td>
                                                                            </tr>
                                                                        );
                                                                    })}
                                                                </tbody>
                                                            </table>
                                                            {totalPages > 1 && (
                                                                <div className="flex justify-end mt-2 text-xs text-gray-500">
                                                                    <div className="flex items-center gap-2">
                                                                        <button disabled={arDetailPage <= 1} onClick={() => setArDetailPage(p => p - 1)}
                                                                            className="px-2 py-1 rounded border border-gray-200 disabled:opacity-30 hover:bg-gray-100">← ก่อนหน้า</button>
                                                                        <span className="font-medium">{arDetailPage} / {totalPages}</span>
                                                                        <button disabled={arDetailPage >= totalPages} onClick={() => setArDetailPage(p => p + 1)}
                                                                            className="px-2 py-1 rounded border border-gray-200 disabled:opacity-30 hover:bg-gray-100">ถัดไป →</button>
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </>
                                                    );
                                                })()
                                            )}
                                        </>
                                    );
                                })()}
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
