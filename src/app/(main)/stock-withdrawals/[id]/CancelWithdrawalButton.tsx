'use client';

import { useState } from 'react';
import { cancelStockWithdrawal } from '@/app/actions/stock-withdrawals';
import { useRouter } from 'next/navigation';
import ConfirmModal from '@/components/ConfirmModal';
import AlertModal from '@/components/AlertModal';

interface CancelWithdrawalButtonProps {
    id: string;
    withdrawalNumber: string;
    compact?: boolean;
}

export default function CancelWithdrawalButton({
    id,
    withdrawalNumber,
    compact = false,
}: CancelWithdrawalButtonProps) {
    const router = useRouter();
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [alertModal, setAlertModal] = useState<{
        open: boolean;
        message: string;
        type: 'success' | 'error' | 'warning';
        title?: string;
    }>({ open: false, message: '', type: 'error' });

    const handleConfirmCancel = async () => {
        setLoading(true);
        try {
            await cancelStockWithdrawal(id);
            setConfirmOpen(false);
            router.refresh();
            setAlertModal({
                open: true,
                message: `ยกเลิกใบเบิกสินค้า ${withdrawalNumber} เรียบร้อยแล้ว สต็อกถูกคืนกลับเข้าคลังแล้ว`,
                type: 'success',
                title: 'ยกเลิกสำเร็จ',
            });
        } catch (error) {
            setConfirmOpen(false);
            setAlertModal({
                open: true,
                message: (error as Error).message || 'ไม่สามารถยกเลิกใบเบิกสินค้าได้',
                type: 'error',
                title: 'เกิดข้อผิดพลาด',
            });
        } finally {
            setLoading(false);
        }
    };

    return (
        <>
            <button
                type="button"
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setConfirmOpen(true);
                }}
                disabled={loading}
                className={
                    compact
                        ? 'px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-600 hover:bg-red-100 disabled:opacity-50 transition-colors whitespace-nowrap'
                        : 'px-4 py-2 rounded-lg border border-red-200 bg-red-50 text-sm font-medium text-red-600 hover:bg-red-100 disabled:opacity-50 transition-colors whitespace-nowrap'
                }
            >
                {loading ? '⏳ กำลังยกเลิก...' : '❌ ยกเลิกบิล'}
            </button>

            <ConfirmModal
                isOpen={confirmOpen}
                onClose={() => !loading && setConfirmOpen(false)}
                onConfirm={handleConfirmCancel}
                title={`ยืนยันยกเลิกใบเบิก ${withdrawalNumber}`}
                message="สต็อกสินค้าที่ถูกตัดออกจากใบเบิกนี้จะถูกคืนกลับเข้าคลังทั้งหมด ยืนยันการยกเลิกบิลหรือไม่?"
                confirmText="ยืนยันยกเลิกบิล"
                cancelText="ปิด"
                variant="danger"
                loading={loading}
            />

            <AlertModal
                open={alertModal.open}
                onClose={() => {
                    setAlertModal((prev) => ({ ...prev, open: false }));
                    router.refresh();
                }}
                message={alertModal.message}
                type={alertModal.type}
                title={alertModal.title}
            />
        </>
    );
}
