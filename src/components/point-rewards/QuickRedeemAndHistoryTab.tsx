'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Pagination from '@/components/Pagination';
import { formatDateTime } from '@/lib/utils';
import { redeemPoints } from '@/app/actions/customers';
import { getRedemptionHistory } from '@/app/actions/point-rewards';
import CustomerSearchPicker from './CustomerSearchPicker';
import type { CustomerSearchItem, HistoryResponse, RewardItem } from './types';

interface QuickRedeemAndHistoryTabProps {
    activeRewards: RewardItem[];
    initialHistory: HistoryResponse;
    preselectedReward: RewardItem | null;
    onClearPreselectedReward: () => void;
    onNotify: (message: string, type: 'success' | 'error' | 'warning', title?: string) => void;
}

export default function QuickRedeemAndHistoryTab({
    activeRewards,
    initialHistory,
    preselectedReward,
    onClearPreselectedReward,
    onNotify,
}: QuickRedeemAndHistoryTabProps) {
    const [selectedCustomer, setSelectedCustomer] = useState<CustomerSearchItem | null>(null);
    const [pickedRewardId, setPickedRewardId] = useState('');
    const [quickPts, setQuickPts] = useState('');
    const [quickNote, setQuickNote] = useState('');
    const [redeeming, setRedeeming] = useState(false);

    const [history, setHistory] = useState<HistoryResponse>(initialHistory);
    const [histPage, setHistPage] = useState(1);
    const [histSearch, setHistSearch] = useState('');
    const [histFrom, setHistFrom] = useState('');
    const [histTo, setHistTo] = useState('');
    const [histType, setHistType] = useState<'REDEEM' | 'ADJUST' | 'ALL'>('REDEEM');
    const [histLoading, setHistLoading] = useState(false);

    useEffect(() => {
        if (preselectedReward) {
            setPickedRewardId(preselectedReward.id);
            setQuickPts(String(preselectedReward.pointsCost));
            setQuickNote(`แลกของรางวัล: ${preselectedReward.name}`);
            onClearPreselectedReward();
        }
    }, [preselectedReward, onClearPreselectedReward]);

    const reloadHistory = useCallback(
        async (
            p = histPage,
            q = histSearch,
            f = histFrom,
            t = histTo,
            tf: 'REDEEM' | 'ADJUST' | 'ALL' = histType
        ) => {
            setHistLoading(true);
            try {
                const data = await getRedemptionHistory({
                    page: p,
                    search: q,
                    from: f,
                    to: t,
                    typeFilter: tf,
                });
                setHistory(JSON.parse(JSON.stringify(data)));
            } finally {
                setHistLoading(false);
            }
        },
        [histPage, histSearch, histFrom, histTo, histType]
    );

    const handleQuickRedeem = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedCustomer) {
            onNotify('กรุณาค้นหาและเลือกลูกค้าที่ต้องการแลกแต้ม', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }
        const pts = parseInt(quickPts, 10);
        if (!pts || pts <= 0) {
            onNotify('กรุณาระบุจำนวนแต้มที่ต้องการแลก', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }
        if (!quickNote.trim()) {
            onNotify('กรุณาเลือกของรางวัลหรือระบุหมายเหตุ', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }

        setRedeeming(true);
        try {
            await redeemPoints(selectedCustomer.id, pts, quickNote.trim(), pickedRewardId || undefined);
            const nextPts = selectedCustomer.totalPoints - pts;
            setSelectedCustomer({ ...selectedCustomer, totalPoints: nextPts });
            setPickedRewardId('');
            setQuickPts('');
            setQuickNote('');
            setHistPage(1);
            await reloadHistory(1, histSearch, histFrom, histTo, histType);
            onNotify(
                `แลกแต้มให้ "${selectedCustomer.name}" สำเร็จ (${pts.toLocaleString()} แต้ม • คงเหลือ ${nextPts.toLocaleString()} แต้ม)`,
                'success',
                'แลกแต้มสำเร็จ!'
            );
        } catch (err) {
            onNotify((err as Error).message, 'error', 'ไม่สามารถแลกแต้มได้');
        } finally {
            setRedeeming(false);
        }
    };

    return (
        <div className="space-y-6">
            {/* Quick Redeem Form */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-6">
                <h2 className="text-base font-bold text-gray-800 mb-4">🎁 ทำรายการแลกแต้มให้ลูกค้า</h2>
                <form onSubmit={handleQuickRedeem} className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <CustomerSearchPicker
                            label="1. ค้นหาลูกค้า (ชื่อ หรือ เบอร์โทร)"
                            selected={selectedCustomer}
                            onSelect={setSelectedCustomer}
                            accentColor="emerald"
                        />

                        <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                                2. เลือกของรางวัลที่เปิดให้แลก (หรือกรอกเองด้านล่าง)
                            </label>
                            <select
                                value={pickedRewardId}
                                onChange={e => {
                                    const rid = e.target.value;
                                    setPickedRewardId(rid);
                                    const found = activeRewards.find(r => r.id === rid);
                                    if (found) {
                                        setQuickPts(String(found.pointsCost));
                                        setQuickNote(`แลกของรางวัล: ${found.name}`);
                                    }
                                }}
                                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                            >
                                <option value="">-- เลือกจากรายการของรางวัล หรือกรอกเอง --</option>
                                {activeRewards.map(r => (
                                    <option key={r.id} value={r.id}>
                                        {r.name} — ใช้ {r.pointsCost.toLocaleString()} แต้ม
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                        <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                                จำนวนแต้มที่ใช้แลก <span className="text-rose-500">*</span>
                            </label>
                            <input
                                type="number"
                                min={1}
                                value={quickPts}
                                onChange={e => setQuickPts(e.target.value)}
                                placeholder="0"
                                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold outline-none focus:ring-2 focus:ring-amber-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                                ของรางวัล / หมายเหตุ <span className="text-rose-500">*</span>
                            </label>
                            <input
                                type="text"
                                value={quickNote}
                                onChange={e => setQuickNote(e.target.value)}
                                placeholder="เช่น แลกพัดลม 16 นิ้ว, ส่วนลด 100 บาท..."
                                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-amber-500"
                            />
                        </div>
                        <button
                            type="submit"
                            disabled={redeeming || !selectedCustomer}
                            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white font-semibold text-sm hover:from-amber-600 hover:to-orange-600 shadow-md shadow-amber-200 disabled:opacity-50"
                        >
                            {redeeming ? 'กำลังบันทึก...' : '🎁 ยืนยันแลกแต้ม'}
                        </button>
                    </div>
                </form>
            </div>

            {/* Storewide Redemption History */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
                <div className="p-4 border-b border-gray-100 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-bold text-gray-800">📜 ประวัติการแลกแต้มของลูกค้าทั้งหมด</h2>
                        <div className="text-xs bg-amber-50 border border-amber-200 text-amber-800 px-3 py-1.5 rounded-xl font-semibold">
                            แลกของรางวัลรวม {history.totalRedeemCount.toLocaleString()} ครั้ง • ใช้แต้มรวม{' '}
                            {history.totalRedeemedPoints.toLocaleString()} แต้ม
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {([
                            { k: 'REDEEM' as const, l: '🎁 เฉพาะแลกของรางวัล' },
                            { k: 'ADJUST' as const, l: '⚙️ เฉพาะปรับ/ล้างแต้ม' },
                            { k: 'ALL' as const, l: 'ทั้งหมด' },
                        ]).map(t => (
                            <button
                                key={t.k}
                                type="button"
                                onClick={() => {
                                    setHistType(t.k);
                                    setHistPage(1);
                                    reloadHistory(1, histSearch, histFrom, histTo, t.k);
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                                    histType === t.k
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                }`}
                            >
                                {t.l}
                            </button>
                        ))}

                        <input
                            type="date"
                            value={histFrom}
                            onChange={e => {
                                setHistFrom(e.target.value);
                                setHistPage(1);
                                reloadHistory(1, histSearch, e.target.value, histTo, histType);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs"
                        />
                        <span className="text-xs text-gray-400">ถึง</span>
                        <input
                            type="date"
                            value={histTo}
                            onChange={e => {
                                setHistTo(e.target.value);
                                setHistPage(1);
                                reloadHistory(1, histSearch, histFrom, e.target.value, histType);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs"
                        />

                        <div className="flex gap-1.5 ml-auto">
                            <input
                                type="text"
                                value={histSearch}
                                onChange={e => setHistSearch(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                        setHistPage(1);
                                        reloadHistory(1, histSearch, histFrom, histTo, histType);
                                    }
                                }}
                                placeholder="ค้นหาชื่อลูกค้า, ของรางวัล..."
                                className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs w-48 sm:w-56"
                            />
                            <button
                                type="button"
                                onClick={() => {
                                    setHistPage(1);
                                    reloadHistory(1, histSearch, histFrom, histTo, histType);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-xs font-medium hover:bg-gray-200"
                            >
                                ค้นหา
                            </button>
                        </div>
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full">
                        <thead>
                            <tr className="bg-gray-50 border-b border-gray-100">
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">วัน-เวลา</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">ลูกค้า</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">ประเภท</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">ของรางวัล / รายละเอียด</th>
                                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">แต้ม</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {histLoading ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-12 text-center text-gray-400 text-sm">
                                        กำลังโหลด...
                                    </td>
                                </tr>
                            ) : history.records.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-12 text-center text-gray-400 text-sm">
                                        ไม่พบรายการในช่วงที่เลือก
                                    </td>
                                </tr>
                            ) : (
                                history.records.map(r => {
                                    const isAdd = r.type === 'ADJUST_ADD';
                                    const badge =
                                        r.type === 'REDEEM'
                                            ? { text: '🎁 แลกแต้ม', cls: 'bg-amber-50 text-amber-700' }
                                            : r.type === 'ADJUST_ADD'
                                              ? { text: '➕ ปรับเพิ่ม', cls: 'bg-blue-50 text-blue-700' }
                                              : r.type === 'ADJUST_DEDUCT'
                                                ? { text: '➖ ปรับลด', cls: 'bg-rose-50 text-rose-700' }
                                                : { text: '🧹 ล้างแต้ม', cls: 'bg-red-50 text-red-700' };

                                    return (
                                        <tr key={r.id} className="hover:bg-gray-50">
                                            <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                                                {formatDateTime(r.createdAt)}
                                            </td>
                                            <td className="px-4 py-3">
                                                <Link
                                                    href={`/customers/${r.customer.id}`}
                                                    className="text-sm font-medium text-emerald-700 hover:underline"
                                                >
                                                    {r.customer.name}
                                                </Link>
                                                <p className="text-xs text-gray-400">
                                                    {r.customer.phone} • คงเหลือ {r.customer.totalPoints.toLocaleString()} แต้ม
                                                </p>
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${badge.cls}`}>
                                                    {badge.text}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-sm text-gray-700">{r.description || '-'}</td>
                                            <td
                                                className={`px-4 py-3 text-sm font-bold text-right whitespace-nowrap ${
                                                    isAdd ? 'text-blue-600' : 'text-amber-600'
                                                }`}
                                            >
                                                {isAdd ? '+' : '-'}
                                                {r.points.toLocaleString()}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {history.totalPages > 1 && (
                    <Pagination
                        page={histPage}
                        totalPages={history.totalPages}
                        onPageChange={p => {
                            setHistPage(p);
                            reloadHistory(p, histSearch, histFrom, histTo, histType);
                        }}
                    />
                )}
            </div>
        </div>
    );
}
