'use client';

import { useState, useCallback } from 'react';
import PageHeader from '@/components/PageHeader';
import AlertModal from '@/components/AlertModal';
import ConfirmModal from '@/components/ConfirmModal';
import {
    getPointRewards,
    createPointReward,
    updatePointReward,
    togglePointRewardActive,
    deletePointReward,
} from '@/app/actions/point-rewards';
import RewardCatalogTab from '@/components/point-rewards/RewardCatalogTab';
import RewardFormModal from '@/components/point-rewards/RewardFormModal';
import QuickRedeemAndHistoryTab from '@/components/point-rewards/QuickRedeemAndHistoryTab';
import PointAdjustmentTab from '@/components/point-rewards/PointAdjustmentTab';
import type {
    CustomerGroupOption,
    HistoryResponse,
    RewardItem,
} from '@/components/point-rewards/types';

export default function PointRewardsClient({
    initialRewards,
    initialHistory,
    customerGroups,
    isAdmin,
}: {
    initialRewards: RewardItem[];
    initialHistory: HistoryResponse;
    customerGroups: CustomerGroupOption[];
    isAdmin: boolean;
}) {
    const currentThaiYear = new Date().getFullYear() + 543;
    const [activeTab, setActiveTab] = useState<'catalog' | 'redeem' | 'adjust'>('catalog');

    const [rewards, setRewards] = useState<RewardItem[]>(initialRewards);
    const [rewardSearch, setRewardSearch] = useState('');
    const [catalogLoading, setCatalogLoading] = useState(false);

    const [showRewardModal, setShowRewardModal] = useState(false);
    const [editingReward, setEditingReward] = useState<RewardItem | null>(null);
    const [savingReward, setSavingReward] = useState(false);
    const [deletingReward, setDeletingReward] = useState<RewardItem | null>(null);
    const [preselectedReward, setPreselectedReward] = useState<RewardItem | null>(null);

    const [alertModal, setAlertModal] = useState<{
        open: boolean;
        message: string;
        type: 'success' | 'error' | 'warning';
        title?: string;
    }>({ open: false, message: '', type: 'error' });

    const notify = useCallback(
        (message: string, type: 'success' | 'error' | 'warning', title?: string) => {
            setAlertModal({ open: true, message, type, title });
        },
        []
    );

    const reloadCatalog = useCallback(
        async (q: string = rewardSearch) => {
            setCatalogLoading(true);
            try {
                const data = await getPointRewards({
                    ...(q ? { search: q } : {}),
                });
                setRewards(JSON.parse(JSON.stringify(data.rewards)));
            } finally {
                setCatalogLoading(false);
            }
        },
        [rewardSearch]
    );

    const handleSaveReward = async (data: {
        name: string;
        pointsCost: number;
        description: string;
        isActive: boolean;
    }) => {
        if (!data.name) {
            notify('กรุณาระบุชื่อของรางวัล', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }
        if (data.pointsCost <= 0) {
            notify('กรุณาระบุแต้มที่ใช้แลกมากกว่า 0', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }

        setSavingReward(true);
        try {
            if (editingReward) {
                await updatePointReward(editingReward.id, data);
            } else {
                await createPointReward(data);
            }
            setShowRewardModal(false);
            await reloadCatalog(rewardSearch);
            notify(editingReward ? 'แก้ไขของรางวัลเรียบร้อย' : 'เพิ่มของรางวัลเรียบร้อย', 'success', 'สำเร็จ');
        } catch (err) {
            notify((err as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setSavingReward(false);
        }
    };

    return (
        <div className="animate-fade-in">
            <PageHeader
                title="🏆 ของรางวัล & แลกแต้ม"
                subtitle="บันทึกของรางวัลที่ใช้แต้มแลกประจำปี ทำรายการแลกแต้ม ดูประวัติการแลกแต้ม และปรับแก้ไข/ล้างแต้มลูกค้า"
                actions={
                    <button
                        type="button"
                        onClick={() => {
                            setEditingReward(null);
                            setShowRewardModal(true);
                        }}
                        className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white font-medium text-sm hover:from-amber-600 hover:to-orange-600 shadow-md shadow-amber-200"
                    >
                        + เพิ่มของรางวัลแลกแต้ม
                    </button>
                }
            />

            <div className="flex flex-wrap gap-2 mb-5">
                <button
                    type="button"
                    onClick={() => setActiveTab('catalog')}
                    className={`px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                        activeTab === 'catalog'
                            ? 'bg-amber-500 text-white shadow-md shadow-amber-200'
                            : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                >
                    🏆 ของรางวัลที่ใช้แต้มแลก ({rewards.length})
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('redeem')}
                    className={`px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                        activeTab === 'redeem'
                            ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200'
                            : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                >
                    🎁 แลกแต้ม &amp; ประวัติการแลกแต้ม
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('adjust')}
                    className={`px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                        activeTab === 'adjust'
                            ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                            : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                >
                    ⚙️ ปรับแก้ไข / ล้างแต้มลูกค้า
                </button>
            </div>

            {activeTab === 'catalog' && (
                <RewardCatalogTab
                    rewards={rewards}
                    search={rewardSearch}
                    loading={catalogLoading}
                    onSearchChange={setRewardSearch}
                    onTriggerSearch={() => reloadCatalog(rewardSearch)}
                    onToggleActive={async rw => {
                        try {
                            await togglePointRewardActive(rw.id, !rw.isActive);
                            await reloadCatalog(rewardSearch);
                        } catch (err) {
                            notify((err as Error).message, 'error', 'เกิดข้อผิดพลาด');
                        }
                    }}
                    onEdit={rw => {
                        setEditingReward(rw);
                        setShowRewardModal(true);
                    }}
                    onDelete={setDeletingReward}
                    onUseForRedeem={rw => {
                        setPreselectedReward(rw);
                        setActiveTab('redeem');
                    }}
                />
            )}

            {activeTab === 'redeem' && (
                <QuickRedeemAndHistoryTab
                    activeRewards={rewards.filter(r => r.isActive)}
                    initialHistory={initialHistory}
                    preselectedReward={preselectedReward}
                    onClearPreselectedReward={() => setPreselectedReward(null)}
                    onNotify={notify}
                />
            )}

            {activeTab === 'adjust' && (
                <PointAdjustmentTab
                    customerGroups={customerGroups}
                    isAdmin={isAdmin}
                    currentThaiYear={currentThaiYear}
                    onNotify={notify}
                />
            )}

            <RewardFormModal
                open={showRewardModal}
                editingReward={editingReward}
                saving={savingReward}
                onClose={() => setShowRewardModal(false)}
                onSubmit={handleSaveReward}
            />

            <ConfirmModal
                isOpen={!!deletingReward}
                onClose={() => setDeletingReward(null)}
                onConfirm={async () => {
                    if (!deletingReward) return;
                    try {
                        await deletePointReward(deletingReward.id);
                        setDeletingReward(null);
                        await reloadCatalog(rewardSearch);
                    } catch (err) {
                        notify((err as Error).message, 'error', 'เกิดข้อผิดพลาด');
                    }
                }}
                title="ยืนยันการลบของรางวัล"
                message={`ต้องการลบ "${deletingReward?.name || ''}" ออกจากรายการของรางวัลใช่หรือไม่? (ประวัติการแลกแต้มเดิมของลูกค้าจะยังคงอยู่ครบถ้วน)`}
                confirmText="ลบของรางวัล"
                variant="danger"
            />

            <AlertModal
                open={alertModal.open}
                onClose={() => setAlertModal(prev => ({ ...prev, open: false }))}
                message={alertModal.message}
                type={alertModal.type}
                title={alertModal.title || 'แจ้งเตือน'}
            />
        </div>
    );
}
