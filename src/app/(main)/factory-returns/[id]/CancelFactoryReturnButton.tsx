'use client';

import { useState } from 'react';
import { cancelFactoryReturn } from '@/app/actions/factory-returns';
import { useRouter } from 'next/navigation';
import ConfirmModal from '@/components/ConfirmModal';
import AlertModal from '@/components/AlertModal';

export default function CancelFactoryReturnButton({
    id,
    returnNumber,
}: {
    id: string;
    returnNumber: string;
}) {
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
            await cancelFactoryReturn(id);
            setConfirmOpen(false);
            router.refresh();
            setAlertModal({
                open: true,
                message: `ยกเลิกใบเคลมคืน ${returnNumber} เรียบร้อยแล้ว สต็อกถูกคืนกลับเข้าคลังแล้ว`,
                type: 'success',
                title: 'ยกเลิกสำเร็จ',
            });
        } catch (error) {
            setConfirmOpen(false);
            setAlertModal({
                open: true,
                message: (error as Error).message || 'ไม่สามารถยกเลิกใบเคลมคืนได้',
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
                onClick={() => setConfirmOpen(true)}
                disabled={loading}
                className="px-4 py-2 rounded-lg border border-red-200 bg-red-50 text-sm font-medium text-red-600 hover:bg-red-100 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
                {loading ? '⏳ กำลังยกเลิก...' : '❌ ยกเลิกบิล'}
            </button>

            <ConfirmModal
                isOpen={confirmOpen}
                onClose={() => !loading && setConfirmOpen(false)}
                onConfirm={handleConfirmCancel}
                title={`ยืนยันยกเลิกใบเคลมคืน ${returnNumber}`}
                message="สต็อกสินค้าที่ถูกตัดออกจากใบเคลมคืนนี้จะถูกคืนกลับเข้าคลังทั้งหมด ยืนยันการยกเลิกบิลหรือไม่?"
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
