'use client';

import { useState, useEffect, useCallback } from 'react';
import { adjustCustomerPoints } from '@/app/actions/customers';
import { getBulkResetPreview, bulkResetCustomerPoints } from '@/app/actions/point-rewards';
import CustomerSearchPicker from './CustomerSearchPicker';
import type { CustomerGroupOption, CustomerSearchItem } from './types';

interface PointAdjustmentTabProps {
    customerGroups: CustomerGroupOption[];
    isAdmin: boolean;
    currentThaiYear: number;
    onNotify: (message: string, type: 'success' | 'error' | 'warning', title?: string) => void;
}

export default function PointAdjustmentTab({
    customerGroups,
    isAdmin,
    currentThaiYear,
    onNotify,
}: PointAdjustmentTabProps) {
    const [adjCustomer, setAdjCustomer] = useState<CustomerSearchItem | null>(null);
    const [adjMode, setAdjMode] = useState<'ADD' | 'DEDUCT' | 'SET'>('ADD');
    const [adjAmount, setAdjAmount] = useState('');
    const [adjReason, setAdjReason] = useState('');
    const [adjSaving, setAdjSaving] = useState(false);

    const [bulkGroupId, setBulkGroupId] = useState('');
    const [bulkPreview, setBulkPreview] = useState<{ customerCount: number; totalPoints: number } | null>(null);
    const [bulkReason, setBulkReason] = useState(`ล้างแต้มสะสมประจำปี ${currentThaiYear}`);
    const [bulkConfirmText, setBulkConfirmText] = useState('');
    const [bulkLoading, setBulkLoading] = useState(false);

    const loadBulkPreview = useCallback(
        async (gid: string) => {
            if (!isAdmin) return;
            try {
                const p = await getBulkResetPreview(gid || undefined);
                setBulkPreview(p);
            } catch {}
        },
        [isAdmin]
    );

    useEffect(() => {
        if (isAdmin) loadBulkPreview(bulkGroupId);
    }, [isAdmin, bulkGroupId, loadBulkPreview]);

    const handleIndividualAdjust = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!adjCustomer) {
            onNotify('กรุณาค้นหาและเลือกลูกค้าที่ต้องการปรับแก้ไขแต้ม', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }
        const amt = adjAmount === '' ? (adjMode === 'SET' ? 0 : NaN) : parseInt(adjAmount, 10);
        if (isNaN(amt) || amt < 0 || ((adjMode === 'ADD' || adjMode === 'DEDUCT') && amt <= 0)) {
            onNotify('กรุณาระบุจำนวนแต้มให้ถูกต้อง', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }
        if (!adjReason.trim()) {
            onNotify('กรุณาระบุเหตุผลการปรับแก้ไขแต้ม', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }

        setAdjSaving(true);
        try {
            const res = await adjustCustomerPoints(adjCustomer.id, adjMode, amt, adjReason.trim());
            setAdjCustomer({ ...adjCustomer, totalPoints: res.newPoints });
            setAdjAmount('');
            setAdjReason('');
            if (isAdmin) loadBulkPreview(bulkGroupId);
            onNotify(
                `ปรับแต้ม "${adjCustomer.name}" สำเร็จ (${res.oldPoints.toLocaleString()} → ${res.newPoints.toLocaleString()} แต้ม)`,
                'success',
                'ปรับแก้ไขแต้มสำเร็จ'
            );
        } catch (err) {
            onNotify((err as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setAdjSaving(false);
        }
    };

    const handleBulkReset = async () => {
        if (bulkConfirmText.trim() !== 'ล้างแต้ม') {
            onNotify('กรุณาพิมพ์คำว่า "ล้างแต้ม" เพื่อยืนยันการล้างแต้มลูกค้า', 'warning', 'ยืนยันไม่ถูกต้อง');
            return;
        }
        setBulkLoading(true);
        try {
            const res = await bulkResetCustomerPoints({
                customerGroupId: bulkGroupId || undefined,
                reason: bulkReason,
            });
            setBulkConfirmText('');
            await loadBulkPreview(bulkGroupId);
            onNotify(
                `ล้างแต้มเป็น 0 สำเร็จ จำนวน ${res.resetCount.toLocaleString()} ราย (รวม ${res.totalPointsCleared.toLocaleString()} แต้ม) พร้อมบันทึกประวัติครบทุกคน`,
                'success',
                'ล้างแต้มสำเร็จ!'
            );
        } catch (err) {
            onNotify((err as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setBulkLoading(false);
        }
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Individual Customer Point Adjustment */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-6 space-y-4">
                <div>
                    <h2 className="text-base font-bold text-gray-800">⚙️ ปรับแก้ไข / ล้างแต้มรายบุคคล</h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                        ค้นหาลูกค้าเพื่อเพิ่มแต้ม ลดแต้ม หรือล้างแต้มเป็น 0 พร้อมบันทึกเหตุผลลงประวัติแต้ม
                    </p>
                </div>

                <form onSubmit={handleIndividualAdjust} className="space-y-4">
                    <CustomerSearchPicker
                        label="เลือกลูกค้า"
                        selected={adjCustomer}
                        onSelect={setAdjCustomer}
                        accentColor="indigo"
                    />

                    <div className="grid grid-cols-3 gap-1.5 bg-gray-100 p-1 rounded-xl">
                        <button
                            type="button"
                            onClick={() => {
                                setAdjMode('ADD');
                                setAdjAmount('');
                            }}
                            className={`py-2 rounded-lg text-xs font-semibold ${
                                adjMode === 'ADD' ? 'bg-white text-emerald-700 shadow-xs' : 'text-gray-600'
                            }`}
                        >
                            ➕ เพิ่มแต้ม
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setAdjMode('DEDUCT');
                                setAdjAmount('');
                            }}
                            className={`py-2 rounded-lg text-xs font-semibold ${
                                adjMode === 'DEDUCT' ? 'bg-white text-rose-700 shadow-xs' : 'text-gray-600'
                            }`}
                        >
                            ➖ ลดแต้ม
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setAdjMode('SET');
                                setAdjAmount('0');
                                if (!adjReason) setAdjReason(`ล้างแต้มสะสมประจำปี ${currentThaiYear}`);
                            }}
                            className={`py-2 rounded-lg text-xs font-semibold ${
                                adjMode === 'SET' ? 'bg-white text-indigo-700 shadow-xs' : 'text-gray-600'
                            }`}
                        >
                            🧹 ล้าง / ตั้งยอด
                        </button>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                            {adjMode === 'ADD'
                                ? 'จำนวนแต้มที่เพิ่ม (+)'
                                : adjMode === 'DEDUCT'
                                  ? 'จำนวนแต้มที่ลด (-)'
                                  : 'ยอดแต้มใหม่ที่ต้องการตั้ง (ใส่ 0 เพื่อล้างแต้ม)'}
                        </label>
                        <input
                            type="number"
                            min={adjMode === 'SET' ? 0 : 1}
                            value={adjAmount}
                            onChange={e => setAdjAmount(e.target.value)}
                            placeholder={adjMode === 'SET' ? '0' : 'ระบุจำนวนแต้ม...'}
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                            เหตุผล / หมายเหตุ <span className="text-rose-500">*</span>
                        </label>
                        <input
                            type="text"
                            value={adjReason}
                            onChange={e => setAdjReason(e.target.value)}
                            placeholder="เช่น ล้างแต้มสะสมประจำปี, ปรับปรุงแต้มย้อนหลัง..."
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={adjSaving || !adjCustomer}
                        className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 text-white font-semibold text-sm hover:from-indigo-600 hover:to-violet-700 shadow-md shadow-indigo-200 disabled:opacity-50"
                    >
                        {adjSaving ? 'กำลังบันทึก...' : 'บันทึกการปรับแก้ไขแต้ม'}
                    </button>
                </form>
            </div>

            {/* Yearly Bulk Reset Card (ADMIN Only) */}
            {isAdmin && (
                <div className="bg-white rounded-xl shadow-md border border-rose-100 p-6 space-y-4">
                    <div>
                        <h2 className="text-base font-bold text-rose-700">
                            🧹 ล้างแต้มสะสมประจำปี (เป็น 0 แต้มแบบกลุ่ม)
                        </h2>
                        <p className="text-xs text-gray-500 mt-0.5">
                            สำหรับผู้ดูแลระบบ (ADMIN) ใช้ล้างแต้มสะสมลูกค้าเมื่อสิ้นสุดรอบปี โดยระบบจะบันทึกประวัติการล้างแต้มให้ลูกค้าทุกรายอัตโนมัติ
                        </p>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                            ขอบเขตลูกค้าที่ต้องการล้างแต้ม
                        </label>
                        <select
                            value={bulkGroupId}
                            onChange={e => setBulkGroupId(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-rose-500 bg-white"
                        >
                            <option value="">ลูกค้าทุกกลุ่มทั้งร้าน</option>
                            {customerGroups.map(g => (
                                <option key={g.id} value={g.id}>
                                    เฉพาะกลุ่ม: {g.name}
                                </option>
                            ))}
                        </select>
                    </div>

                    {bulkPreview && (
                        <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-800 space-y-1">
                            <div>
                                จำนวนลูกค้าที่มีแต้มคงเหลือมากกว่า 0:{' '}
                                <strong className="text-sm">{bulkPreview.customerCount.toLocaleString()} ราย</strong>
                            </div>
                            <div>
                                รวมแต้มที่จะถูกล้างเป็น 0:{' '}
                                <strong className="text-sm">{bulkPreview.totalPoints.toLocaleString()} แต้ม</strong>
                            </div>
                        </div>
                    )}

                    <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                            เหตุผลที่จะบันทึกในประวัติแต้ม <span className="text-rose-500">*</span>
                        </label>
                        <input
                            type="text"
                            value={bulkReason}
                            onChange={e => setBulkReason(e.target.value)}
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-rose-500"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                            พิมพ์คำว่า <strong className="text-rose-600">ล้างแต้ม</strong> เพื่อปลดล็อกปุ่มยืนยัน
                        </label>
                        <input
                            type="text"
                            value={bulkConfirmText}
                            onChange={e => setBulkConfirmText(e.target.value)}
                            placeholder="พิมพ์คำว่า ล้างแต้ม"
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-rose-500"
                        />
                    </div>

                    <button
                        type="button"
                        onClick={handleBulkReset}
                        disabled={
                            bulkLoading ||
                            bulkConfirmText.trim() !== 'ล้างแต้ม' ||
                            !bulkReason.trim() ||
                            (bulkPreview?.customerCount ?? 0) === 0
                        }
                        className="w-full py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-red-600 text-white font-semibold text-sm hover:from-rose-600 hover:to-red-700 shadow-md shadow-rose-200 disabled:opacity-50"
                    >
                        {bulkLoading ? 'กำลังล้างแต้ม...' : '🧹 ยืนยันล้างแต้มลูกค้าเป็น 0'}
                    </button>
                </div>
            )}
        </div>
    );
}
