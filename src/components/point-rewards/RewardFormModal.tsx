'use client';

import { useState, useEffect } from 'react';
import type { RewardItem } from './types';

interface RewardFormModalProps {
    open: boolean;
    editingReward: RewardItem | null;
    saving: boolean;
    onClose: () => void;
    onSubmit: (data: {
        name: string;
        pointsCost: number;
        description: string;
        isActive: boolean;
    }) => void;
}

export default function RewardFormModal({
    open,
    editingReward,
    saving,
    onClose,
    onSubmit,
}: RewardFormModalProps) {
    const [name, setName] = useState('');
    const [points, setPoints] = useState('');
    const [desc, setDesc] = useState('');
    const [isActive, setIsActive] = useState(true);

    useEffect(() => {
        if (!open) return;
        if (editingReward) {
            setName(editingReward.name);
            setPoints(String(editingReward.pointsCost));
            setDesc(editingReward.description || '');
            setIsActive(editingReward.isActive);
        } else {
            setName('');
            setPoints('');
            setDesc('');
            setIsActive(true);
        }
    }, [open, editingReward]);

    if (!open) return null;

    const handleFormSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSubmit({
            name: name.trim(),
            pointsCost: parseInt(points, 10) || 0,
            description: desc.trim(),
            isActive,
        });
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in">
            <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-md p-6">
                <div className="flex items-start justify-between mb-4">
                    <h3 className="text-lg font-bold text-gray-800">
                        {editingReward ? '✏️ แก้ไขของรางวัลแลกแต้ม' : '🏆 เพิ่มของรางวัลแลกแต้ม'}
                    </h3>
                    <button
                        type="button"
                        onClick={() => !saving && onClose()}
                        className="text-gray-400 hover:text-gray-600 text-lg leading-none"
                    >
                        ✕
                    </button>
                </div>

                <form onSubmit={handleFormSubmit} className="space-y-4">
                    <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                            ชื่อของรางวัล <span className="text-rose-500">*</span>
                        </label>
                        <input
                            type="text"
                            value={name}
                            onChange={e => setName(e.target.value)}
                            placeholder="เช่น เสื้อแขนยาว, พัดลม 16 นิ้ว, ส่วนลด 100 บาท..."
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-amber-500"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                            แต้มที่ใช้แลก <span className="text-rose-500">*</span>
                        </label>
                        <input
                            type="number"
                            min={1}
                            value={points}
                            onChange={e => setPoints(e.target.value)}
                            placeholder="เช่น 500"
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold outline-none focus:ring-2 focus:ring-amber-500"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                            รายละเอียด / เงื่อนไขเพิ่มเติม
                        </label>
                        <textarea
                            rows={2}
                            value={desc}
                            onChange={e => setDesc(e.target.value)}
                            placeholder="เช่น จำกัด 1 ชิ้น/ท่าน, เงื่อนไขเพิ่มเติม..."
                            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                        />
                    </div>

                    <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={isActive}
                            onChange={e => setIsActive(e.target.checked)}
                            className="rounded border-gray-300 text-amber-500 focus:ring-amber-500"
                        />
                        เปิดให้เลือกแลกแต้มได้ในขณะนี้
                    </label>

                    <div className="flex justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-medium hover:bg-gray-50"
                        >
                            ยกเลิก
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white text-sm font-semibold hover:from-amber-600 hover:to-orange-600 shadow-md shadow-amber-200 disabled:opacity-50"
                        >
                            {saving ? 'กำลังบันทึก...' : 'บันทึกของรางวัล'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
