'use client';

import { useState, useEffect } from 'react';
import { adjustCustomerPoints } from '@/app/actions/customers';

interface CustomerAdjustPointsModalProps {
    open: boolean;
    customerId: string;
    customerName: string;
    currentPoints: number;
    onClose: () => void;
    onSuccess: (oldPoints: number, newPoints: number) => void;
    onError: (message: string) => void;
}

export default function CustomerAdjustPointsModal({
    open,
    customerId,
    customerName,
    currentPoints,
    onClose,
    onSuccess,
    onError,
}: CustomerAdjustPointsModalProps) {
    const currentThaiYear = new Date().getFullYear() + 543;
    const [mode, setMode] = useState<'ADD' | 'DEDUCT' | 'SET'>('ADD');
    const [amount, setAmount] = useState('');
    const [reason, setReason] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (open) {
            setMode('ADD');
            setAmount('');
            setReason('');
        }
    }, [open]);

    if (!open) return null;

    const previewPoints = (() => {
        const val = parseInt(amount, 10);
        if (mode === 'ADD') return currentPoints + (isNaN(val) || val < 0 ? 0 : val);
        if (mode === 'DEDUCT') return Math.max(0, currentPoints - (isNaN(val) || val < 0 ? 0 : val));
        return isNaN(val) || val < 0 ? currentPoints : val;
    })();

    const handleSubmit = async () => {
        const parsed = amount === '' ? (mode === 'SET' ? 0 : NaN) : parseInt(amount, 10);
        if (isNaN(parsed) || parsed < 0 || ((mode === 'ADD' || mode === 'DEDUCT') && parsed <= 0)) {
            onError('กรุณาระบุจำนวนแต้มให้ถูกต้อง');
            return;
        }
        if (!reason.trim()) {
            onError('กรุณาระบุเหตุผลการปรับแก้ไขแต้ม');
            return;
        }

        setSaving(true);
        try {
            const res = await adjustCustomerPoints(customerId, mode, parsed, reason.trim());
            onSuccess(res.oldPoints, res.newPoints);
        } catch (err) {
            onError((err as Error).message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in">
            <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-md p-6 space-y-4">
                <div className="flex items-start justify-between">
                    <div>
                        <h3 className="text-lg font-bold text-gray-800">⚙️ ปรับแก้ไขแต้มลูกค้า</h3>
                        <p className="text-xs text-gray-500 mt-0.5">{customerName}</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => !saving && onClose()}
                        className="text-gray-400 hover:text-gray-600 text-lg leading-none"
                    >
                        ✕
                    </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5 bg-gray-100 p-1 rounded-xl">
                    <button
                        type="button"
                        onClick={() => {
                            setMode('ADD');
                            setAmount('');
                        }}
                        className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                            mode === 'ADD' ? 'bg-white text-emerald-700 shadow-xs' : 'text-gray-600'
                        }`}
                    >
                        ➕ เพิ่มแต้ม
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setMode('DEDUCT');
                            setAmount('');
                        }}
                        className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                            mode === 'DEDUCT' ? 'bg-white text-rose-700 shadow-xs' : 'text-gray-600'
                        }`}
                    >
                        ➖ ลดแต้ม
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setMode('SET');
                            setAmount('0');
                            if (!reason) setReason(`ล้างแต้มสะสมประจำปี ${currentThaiYear}`);
                        }}
                        className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                            mode === 'SET' ? 'bg-white text-indigo-700 shadow-xs' : 'text-gray-600'
                        }`}
                    >
                        🧹 ล้าง / ตั้งยอด
                    </button>
                </div>

                <div className="rounded-xl bg-gray-50 border border-gray-200 p-3 flex items-center justify-between">
                    <div>
                        <p className="text-[11px] text-gray-500">แต้มปัจจุบัน</p>
                        <p className="text-lg font-bold text-gray-700">{currentPoints.toLocaleString()}</p>
                    </div>
                    <span className="text-gray-400 text-lg">→</span>
                    <div className="text-right">
                        <p className="text-[11px] text-gray-500">แต้มหลังปรับ</p>
                        <p className="text-xl font-bold text-indigo-600">{previewPoints.toLocaleString()}</p>
                    </div>
                </div>

                <div>
                    <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-gray-600">
                            {mode === 'ADD'
                                ? 'จำนวนแต้มที่ต้องการเพิ่ม (+)'
                                : mode === 'DEDUCT'
                                  ? 'จำนวนแต้มที่ต้องการลด (-)'
                                  : 'ยอดแต้มใหม่ที่ต้องการตั้ง (ใส่ 0 เพื่อล้างแต้ม)'}
                        </label>
                        {mode === 'SET' && (
                            <button
                                type="button"
                                onClick={() => setAmount('0')}
                                className="text-xs font-semibold text-rose-600 hover:underline"
                            >
                                ตั้งเป็น 0 (ล้างแต้ม)
                            </button>
                        )}
                    </div>
                    <input
                        type="number"
                        min={mode === 'SET' ? 0 : 1}
                        value={amount}
                        onChange={e => setAmount(e.target.value)}
                        placeholder={mode === 'SET' ? '0' : 'ระบุจำนวนแต้ม...'}
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                </div>

                <div>
                    <label className="text-xs font-semibold text-gray-600 mb-1 block">
                        เหตุผล / หมายเหตุ <span className="text-rose-500">*</span>
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                        {[
                            `ล้างแต้มสะสมประจำปี ${currentThaiYear}`,
                            'ปรับเพิ่มแต้มย้อนหลัง',
                            'แก้ไขแต้มคีย์ผิด',
                        ].map(preset => (
                            <button
                                key={preset}
                                type="button"
                                onClick={() => setReason(preset)}
                                className="px-2.5 py-1 rounded-full bg-gray-100 hover:bg-indigo-50 hover:text-indigo-700 text-[11px] text-gray-600 transition-colors"
                            >
                                {preset}
                            </button>
                        ))}
                    </div>
                    <input
                        type="text"
                        value={reason}
                        onChange={e => setReason(e.target.value)}
                        placeholder="ระบุเหตุผลเพื่อบันทึกไว้ในประวัติแต้ม..."
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
                    >
                        ยกเลิก
                    </button>
                    <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={saving}
                        className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 text-white text-sm font-medium hover:from-indigo-600 hover:to-violet-700 shadow-md shadow-indigo-200 disabled:opacity-50"
                    >
                        {saving ? 'กำลังบันทึก...' : 'บันทึกการปรับแต้ม'}
                    </button>
                </div>
            </div>
        </div>
    );
}
