'use client';

import type { RewardItem } from './types';

interface RewardCatalogTabProps {
    rewards: RewardItem[];
    search: string;
    loading: boolean;
    onSearchChange: (q: string) => void;
    onTriggerSearch: () => void;
    onToggleActive: (reward: RewardItem) => void;
    onEdit: (reward: RewardItem) => void;
    onDelete: (reward: RewardItem) => void;
    onUseForRedeem: (reward: RewardItem) => void;
}

export default function RewardCatalogTab({
    rewards,
    search,
    loading,
    onSearchChange,
    onTriggerSearch,
    onToggleActive,
    onEdit,
    onDelete,
    onUseForRedeem,
}: RewardCatalogTabProps) {
    return (
        <div className="space-y-4">
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-gray-500">
                    รายการของรางวัลทั้งหมด <strong>{rewards.length}</strong> รายการ (เปิดให้แลก{' '}
                    <strong className="text-emerald-600">{rewards.filter(r => r.isActive).length}</strong> รายการ)
                </p>

                <div className="flex gap-2">
                    <input
                        type="text"
                        value={search}
                        onChange={e => onSearchChange(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === 'Enter') onTriggerSearch();
                        }}
                        placeholder="ค้นหาชื่อของรางวัล..."
                        className="px-3.5 py-1.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-amber-500"
                    />
                    <button
                        type="button"
                        onClick={onTriggerSearch}
                        className="px-3.5 py-1.5 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium hover:bg-gray-200"
                    >
                        ค้นหา
                    </button>
                </div>
            </div>

            {loading ? (
                <div className="text-center py-12 text-gray-400">กำลังโหลดรายการของรางวัล...</div>
            ) : rewards.length === 0 ? (
                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-12 text-center space-y-3">
                    <p className="text-4xl">🏆</p>
                    <p className="text-gray-600 font-medium">ยังไม่มีรายการของรางวัล</p>
                    <p className="text-xs text-gray-400">
                        กดปุ่ม &ldquo;+ เพิ่มของรางวัลแลกแต้ม&rdquo; เพื่อบันทึกรายการของรางวัลที่ใช้แต้มแลกของร้าน
                    </p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {rewards.map(rw => (
                        <div
                            key={rw.id}
                            className={`bg-white rounded-xl shadow-md border p-5 flex flex-col justify-between transition-all ${
                                rw.isActive ? 'border-gray-100' : 'border-gray-200 opacity-65 bg-gray-50'
                            }`}
                        >
                            <div>
                                <div className="flex items-start justify-between gap-2 mb-2">
                                    <h3 className="text-base font-bold text-gray-800">{rw.name}</h3>
                                    <button
                                        type="button"
                                        onClick={() => onToggleActive(rw)}
                                        className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-colors ${
                                            rw.isActive
                                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                                : 'bg-gray-200 text-gray-600 hover:bg-gray-300'
                                        }`}
                                    >
                                        {rw.isActive ? '● เปิดให้แลก' : '○ ปิดชั่วคราว'}
                                    </button>
                                </div>

                                {rw.description && (
                                    <p className="text-xs text-gray-500 mt-1 whitespace-pre-wrap">{rw.description}</p>
                                )}

                                <div className="mt-3 inline-flex items-baseline gap-1 bg-amber-50/70 px-3 py-1.5 rounded-xl">
                                    <span className="text-xs text-amber-700">ใช้แต้ม:</span>
                                    <span className="text-lg font-black text-amber-600">
                                        {rw.pointsCost.toLocaleString()}
                                    </span>
                                    <span className="text-xs text-amber-700">แต้ม</span>
                                </div>
                            </div>

                            <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between gap-2">
                                {rw.isActive ? (
                                    <button
                                        type="button"
                                        onClick={() => onUseForRedeem(rw)}
                                        className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold"
                                    >
                                        🎁 นำไปแลกให้ลูกค้า
                                    </button>
                                ) : (
                                    <span />
                                )}

                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => onEdit(rw)}
                                        className="text-xs text-blue-600 hover:underline font-medium"
                                    >
                                        แก้ไข
                                    </button>
                                    <span className="text-gray-300">|</span>
                                    <button
                                        type="button"
                                        onClick={() => onDelete(rw)}
                                        className="text-xs text-rose-500 hover:underline font-medium"
                                    >
                                        ลบ
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
