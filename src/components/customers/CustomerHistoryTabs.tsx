'use client';

import Link from 'next/link';
import StatusBadge from '@/components/StatusBadge';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils';

export interface CustomerPointTx {
    id: string;
    type: string;
    points: number;
    reference?: string | null;
    description: string | null;
    createdAt: string;
}

export interface CustomerSaleRecord {
    id: string;
    saleNumber: string;
    status: string;
    totalAmount: string;
    totalPoints: number;
    createdAt: string;
    items: {
        id: string;
        quantity: number;
        unitPrice: string;
        points: number;
        product: { name: string; code: string; unit?: string };
        warehouse: { name: string };
    }[];
}

function getPointTxDisplay(pt: CustomerPointTx) {
    switch (pt.type) {
        case 'EARN':
            return { label: '✅ ได้รับแต้มจากการซื้อ', sign: '+', colorClass: 'text-emerald-600' };
        case 'REDEEM':
            return { label: '🎁 แลกของรางวัล / ใช้แต้ม', sign: '-', colorClass: 'text-amber-600' };
        case 'ADJUST_ADD':
            return { label: '➕ ปรับเพิ่มแต้ม', sign: '+', colorClass: 'text-blue-600' };
        case 'ADJUST_DEDUCT':
            return { label: '➖ ปรับลดแต้ม', sign: '-', colorClass: 'text-rose-600' };
        case 'RESET':
            return { label: '🧹 ล้างแต้มสะสม', sign: '-', colorClass: 'text-red-600' };
        default:
            return { label: pt.type, sign: pt.points >= 0 ? '+' : '', colorClass: 'text-gray-700' };
    }
}

export default function CustomerHistoryTabs({
    tab,
    onTabChange,
    sales,
    pointTransactions,
    redemptionTransactions,
    totalRedeemedPoints,
}: {
    tab: 'sales' | 'points' | 'redemptions';
    onTabChange: (tab: 'sales' | 'points' | 'redemptions') => void;
    sales: CustomerSaleRecord[];
    pointTransactions: CustomerPointTx[];
    redemptionTransactions: CustomerPointTx[];
    totalRedeemedPoints: number;
}) {
    return (
        <>
            <div className="flex flex-wrap gap-1.5 mb-4">
                <button
                    type="button"
                    onClick={() => onTabChange('sales')}
                    className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors ${
                        tab === 'sales'
                            ? 'bg-emerald-500 text-white shadow-md'
                            : 'bg-white text-gray-500 hover:bg-gray-50 border border-gray-200'
                    }`}
                >
                    📦 ประวัติการซื้อ ({sales.length})
                </button>
                <button
                    type="button"
                    onClick={() => onTabChange('points')}
                    className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors ${
                        tab === 'points'
                            ? 'bg-emerald-500 text-white shadow-md'
                            : 'bg-white text-gray-500 hover:bg-gray-50 border border-gray-200'
                    }`}
                >
                    ⭐ ประวัติแต้ม ({pointTransactions.length})
                </button>
                <button
                    type="button"
                    onClick={() => onTabChange('redemptions')}
                    className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors ${
                        tab === 'redemptions'
                            ? 'bg-amber-500 text-white shadow-md shadow-amber-200'
                            : 'bg-white text-gray-600 hover:bg-amber-50 border border-amber-200'
                    }`}
                >
                    🎁 ประวัติการแลกแต้ม ({redemptionTransactions.length})
                </button>
            </div>

            {tab === 'sales' ? (
                <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
                    {sales.length === 0 ? (
                        <div className="text-center py-12 text-gray-400 text-sm">ไม่มีรายการซื้อในช่วงนี้</div>
                    ) : (
                        <div className="divide-y divide-gray-50">
                            {sales.map(sale => (
                                <Link
                                    key={sale.id}
                                    href={`/sales/${sale.id}`}
                                    className="block p-4 hover:bg-gray-50 transition-colors"
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm font-semibold text-gray-800">{sale.saleNumber}</span>
                                            <StatusBadge status={sale.status} />
                                        </div>
                                        <span className="text-sm font-bold text-gray-800">
                                            {formatCurrency(Number(sale.totalAmount))}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between text-xs text-gray-400">
                                        <span>{formatDate(sale.createdAt)}</span>
                                        {sale.totalPoints > 0 && (
                                            <span className="text-emerald-600 font-medium">+{sale.totalPoints} แต้ม</span>
                                        )}
                                    </div>
                                    <div className="mt-2 flex flex-wrap gap-1">
                                        {sale.items.map(item => (
                                            <span
                                                key={item.id}
                                                className="inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-600"
                                            >
                                                {item.product.name} ×{item.quantity}
                                            </span>
                                        ))}
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )}
                </div>
            ) : tab === 'points' ? (
                <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
                    {pointTransactions.length === 0 ? (
                        <div className="text-center py-12 text-gray-400 text-sm">ไม่มีประวัติความเคลื่อนไหวแต้มในช่วงนี้</div>
                    ) : (
                        <div className="divide-y divide-gray-50">
                            {pointTransactions.map(pt => {
                                const meta = getPointTxDisplay(pt);
                                return (
                                    <div key={pt.id} className="flex items-center justify-between p-4 hover:bg-gray-50 gap-3">
                                        <div className="min-w-0">
                                            <p className="text-sm text-gray-800 font-medium">{meta.label}</p>
                                            {pt.description && (
                                                <p className="text-xs text-gray-600 mt-0.5 break-words">📝 {pt.description}</p>
                                            )}
                                            <p className="text-xs text-gray-400 mt-0.5">{formatDateTime(pt.createdAt)}</p>
                                        </div>
                                        <span className={`text-lg font-bold shrink-0 ${meta.colorClass}`}>
                                            {meta.sign}
                                            {pt.points.toLocaleString()}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            ) : (
                <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
                    {redemptionTransactions.length > 0 && (
                        <div className="px-4 py-3 bg-amber-50/70 border-b border-amber-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-amber-800 font-medium">
                                🎁 แลกของรางวัลแล้วทั้งหมด <strong>{redemptionTransactions.length}</strong> ครั้ง
                            </span>
                            <span className="text-amber-900 font-bold">
                                รวมใช้แต้มสะสม: {totalRedeemedPoints.toLocaleString()} แต้ม
                            </span>
                        </div>
                    )}
                    {redemptionTransactions.length === 0 ? (
                        <div className="text-center py-12 text-gray-400 text-sm">
                            ยังไม่มีประวัติการแลกแต้มของลูกค้ารายนี้
                        </div>
                    ) : (
                        <div className="divide-y divide-gray-50">
                            {redemptionTransactions.map(pt => (
                                <div key={pt.id} className="flex items-center justify-between p-4 hover:bg-amber-50/20 gap-3">
                                    <div className="flex items-start gap-3 min-w-0">
                                        <span className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center text-base shrink-0">
                                            🎁
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-gray-800 break-words">
                                                {pt.description || 'แลกแต้มของรางวัล'}
                                            </p>
                                            <p className="text-xs text-gray-400 mt-0.5">{formatDateTime(pt.createdAt)}</p>
                                        </div>
                                    </div>
                                    <span className="text-base sm:text-lg font-bold text-amber-600 shrink-0 whitespace-nowrap">
                                        -{pt.points.toLocaleString()} แต้ม
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </>
    );
}
