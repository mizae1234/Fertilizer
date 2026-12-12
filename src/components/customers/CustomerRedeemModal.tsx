'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import ConfirmModal from '@/components/ConfirmModal';
import { redeemPoints } from '@/app/actions/customers';

export interface PointRewardOption {
    id: string;
    name: string;
    pointsCost: number;
    year: number;
    description: string | null;
    isActive: boolean;
}

interface CustomerRedeemModalProps {
    open: boolean;
    customerId: string;
    customerName: string;
    currentPoints: number;
    activeRewards: PointRewardOption[];
    onClose: () => void;
    onSuccess: (redeemedPoints: number) => void;
    onError: (message: string) => void;
}

export default function CustomerRedeemModal({
    open,
    customerId,
    customerName,
    currentPoints,
    activeRewards,
    onClose,
    onSuccess,
    onError,
}: CustomerRedeemModalProps) {
    const [selectedRewardId, setSelectedRewardId] = useState('');
    const [redeemPts, setRedeemPts] = useState<number>(0);
    const [redeemNote, setRedeemNote] = useState('');
    const [redeeming, setRedeeming] = useState(false);

    useEffect(() => {
        if (open) {
            setSelectedRewardId('');
            setRedeemPts(0);
            setRedeemNote('');
        }
    }, [open]);

    const handleSelectReward = (rw: PointRewardOption) => {
        setSelectedRewardId(rw.id);
        setRedeemPts(rw.pointsCost);
        setRedeemNote(`แลกของรางวัล: ${rw.name}`);
    };

    const handleConfirm = async () => {
        setRedeeming(true);
        try {
            await redeemPoints(customerId, redeemPts, redeemNote, selectedRewardId || undefined);
            onSuccess(redeemPts);
        } catch (err) {
            onError((err as Error).message);
        } finally {
            setRedeeming(false);
        }
    };

    return (
        <ConfirmModal
            isOpen={open}
            onClose={onClose}
            onConfirm={handleConfirm}
            title="🎁 แลกแต้มของรางวัล"
            message=""
            confirmText={redeeming ? 'กำลังดำเนินการ...' : 'ยืนยันแลกแต้ม'}
            variant="primary"
            loading={redeeming}
        >
            <div className="space-y-4 py-2">
                <div className="text-center bg-emerald-50/70 rounded-xl py-2.5 border border-emerald-100">
                    <p className="text-xs text-gray-500">แต้มสะสมคงเหลือของ {customerName}</p>
                    <p className="text-3xl font-bold text-emerald-600">{currentPoints.toLocaleString()}</p>
                </div>

                <div>
                    <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-gray-600">
                            🏆 เลือกของรางวัลที่ตั้งไว้ (คลิกเพื่อดึงแต้มอัตโนมัติ)
                        </label>
                        <Link href="/point-rewards" className="text-xs text-amber-600 hover:underline">
                            + จัดการของรางวัล
                        </Link>
                    </div>
                    {activeRewards.length === 0 ? (
                        <p className="text-xs text-gray-400 bg-gray-50 rounded-xl p-3 text-center">
                            ยังไม่ได้เพิ่มรายการของรางวัลประจำปี (สามารถพิมพ์ระบุเองด้านล่าง หรือไปเพิ่มไว้ในเมนู &ldquo;ของรางวัล &amp; แลกแต้ม&rdquo;)
                        </p>
                    ) : (
                        <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                            {activeRewards.map(rw => {
                                const enough = currentPoints >= rw.pointsCost;
                                const isSelected = selectedRewardId === rw.id;
                                return (
                                    <button
                                        key={rw.id}
                                        type="button"
                                        disabled={!enough}
                                        onClick={() => handleSelectReward(rw)}
                                        className={`w-full text-left px-3 py-2 rounded-xl border text-xs transition-all flex items-center justify-between gap-2 ${
                                            isSelected
                                                ? 'border-amber-500 bg-amber-50 text-amber-900 font-semibold shadow-xs'
                                                : enough
                                                  ? 'border-gray-200 bg-white hover:border-amber-300 hover:bg-amber-50/40 text-gray-700'
                                                  : 'border-gray-100 bg-gray-50 text-gray-400 cursor-not-allowed'
                                        }`}
                                    >
                                        <div className="min-w-0 truncate">
                                            <span>{rw.name}</span>
                                        </div>
                                        <span
                                            className={`shrink-0 font-bold ${
                                                enough ? 'text-amber-600' : 'text-gray-400'
                                            }`}
                                        >
                                            {rw.pointsCost.toLocaleString()} แต้ม {!enough ? '(ไม่พอ)' : ''}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div>
                    <label className="text-sm text-gray-600 mb-1 block">
                        จำนวนแต้มที่ต้องการแลก <span className="text-red-400">*</span>
                    </label>
                    <input
                        type="number"
                        value={redeemPts || ''}
                        onChange={e => {
                            setSelectedRewardId('');
                            setRedeemPts(parseInt(e.target.value) || 0);
                        }}
                        max={currentPoints}
                        min={1}
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="0"
                    />
                </div>

                <div>
                    <label className="text-sm text-gray-600 mb-1 block">
                        ของรางวัลที่แลก / หมายเหตุ <span className="text-red-400">*</span>
                    </label>
                    <textarea
                        value={redeemNote}
                        onChange={e => setRedeemNote(e.target.value)}
                        rows={2}
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                        placeholder="เช่น แลกเสื้อแขนยาว, แลกส่วนลด 100 บาท, แลกปุ๋ย 1 ถุง..."
                    />
                </div>
            </div>
        </ConfirmModal>
    );
}
