'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
    cancelBranchTransfer,
    updateIncomingBranchTransfer,
    approveIncomingBranchTransfer,
    updateOutgoingBranchTransfer,
    approveOutgoingBranchTransfer,
    rejectBranchTransfer,
    deletePendingBranchTransfer,
} from '@/app/actions/branch-transfers';
import BranchProductPicker, {
    type BranchPickerProduct,
} from '@/components/transfers/BranchProductPicker';
import StatusBadge from '@/components/StatusBadge';
import ConfirmModal from '@/components/ConfirmModal';
import AlertModal from '@/components/AlertModal';
import { formatCurrency, formatDateTime, roundQty } from '@/lib/utils';
import { useUser } from '@/hooks/useUser';

interface WarehouseOption {
    id: string;
    name: string;
    isMain?: boolean;
}

interface BranchTransferDetail {
    id: string;
    transferNumber: string;
    direction: 'OUT' | 'IN';
    branchName: string;
    sourceTransferNo: string | null;
    status: string;
    totalAmount: number;
    notes: string | null;
    createdAt: string;
    cancelledAt: string | null;
    cancelReason: string | null;
    warehouse: { id: string; name: string; location?: string | null };
    createdBy: { name: string };
    cancelledBy: { name: string } | null;
    items: {
        id: string;
        quantity: number;
        unitCost: number;
        totalCost: number;
        lotNo: string | null;
        notes: string | null;
        product: {
            id: string;
            name: string;
            code: string;
            unit: string;
            costMethod?: string | null;
            productStocks?: { warehouseId: string; quantity: number }[];
        };
        warehouse: { id: string; name: string };
    }[];
}

interface EditableIncomingItem {
    id?: string;
    productId: string;
    warehouseId: string;
    quantity: number;
    unitCost: number;
    lotNo: string;
    notes: string;
}

export default function BranchTransferDetailPage() {
    const params = useParams();
    const router = useRouter();
    const id = params.id as string;
    const user = useUser();
    const isAdmin = user?.role === 'ADMIN';

    const [bt, setBt] = useState<BranchTransferDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [actionLoading, setActionLoading] = useState<'' | 'approve' | 'reject' | 'delete' | 'cancel'>('');

    // Editable fields for PENDING incoming branch transfers
    const [branchName, setBranchName] = useState('');
    const [sourceTransferNo, setSourceTransferNo] = useState('');
    const [defaultWarehouseId, setDefaultWarehouseId] = useState('');
    const [notes, setNotes] = useState('');
    const [editItems, setEditItems] = useState<EditableIncomingItem[]>([]);
    const [costMethodOverrides, setCostMethodOverrides] = useState<Record<string, string>>({});

    // Reference lookup data for PENDING edit mode
    const [products, setProducts] = useState<BranchPickerProduct[]>([]);
    const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);

    // Modals
    const [showApprove, setShowApprove] = useState(false);
    const [showReject, setShowReject] = useState(false);
    const [showDelete, setShowDelete] = useState(false);
    const [showCancelModal, setShowCancelModal] = useState(false);
    const [cancelReason, setCancelReason] = useState('');
    const [alertModal, setAlertModal] = useState<{
        open: boolean;
        message: string;
        type: 'error' | 'success' | 'warning';
        title?: string;
    }>({ open: false, message: '', type: 'error' });

    const showAlert = useCallback(
        (
            message: string,
            type: 'error' | 'success' | 'warning' = 'error',
            title?: string
        ) => {
            setAlertModal({ open: true, message, type, title });
        },
        []
    );

    const hydrateEditableState = useCallback((data: BranchTransferDetail) => {
        setBranchName(data.branchName || '');
        setSourceTransferNo(data.sourceTransferNo || '');
        setDefaultWarehouseId(data.warehouse?.id || '');
        setNotes(data.notes || '');
        setEditItems(
            data.items.map((it) => ({
                id: it.id,
                productId: it.product.id,
                warehouseId: it.warehouse?.id || data.warehouse.id,
                quantity: it.quantity,
                unitCost: Number(it.unitCost) || 0,
                lotNo: it.lotNo || '',
                notes: it.notes || '',
            }))
        );
    }, []);

    const loadDetail = useCallback(async () => {
        try {
            const res = await fetch(`/api/branch-transfers/${id}`, { cache: 'no-store' });
            if (!res.ok) {
                setBt(null);
                return;
            }
            const data: BranchTransferDetail = await res.json();
            setBt(data);
            hydrateEditableState(data);
        } finally {
            setLoading(false);
        }
    }, [id, hydrateEditableState]);

    useEffect(() => {
        loadDetail();
    }, [loadDetail]);

    const isPending = bt?.status === 'PENDING';
    const isPendingIncoming = bt?.direction === 'IN' && isPending;
    const isPendingOutgoing = bt?.direction === 'OUT' && isPending;

    useEffect(() => {
        if (!isPending) return;
        Promise.all([
            fetch('/api/products').then((r) => r.json()),
            fetch('/api/warehouses').then((r) => r.json()),
        ]).then(([p, w]) => {
            setProducts(Array.isArray(p) ? p : []);
            setWarehouses(Array.isArray(w) ? w : []);
        });
    }, [isPending]);

    const reversalPreview = useMemo(() => {
        if (!bt) return [];
        const map = new Map<
            string,
            {
                key: string;
                name: string;
                code: string;
                unit: string;
                warehouseName: string;
                totalQty: number;
                beforeQty: number;
                afterQty: number;
            }
        >();

        for (const item of bt.items) {
            const whId = item.warehouse?.id || bt.warehouse.id;
            const whName = item.warehouse?.name || bt.warehouse.name;
            const key = `${item.product.id}_${whId}`;
            const qty = roundQty(item.quantity);
            const existing = map.get(key);
            if (existing) {
                existing.totalQty = roundQty(existing.totalQty + qty);
                existing.afterQty =
                    bt.direction === 'OUT'
                        ? roundQty(existing.beforeQty + existing.totalQty)
                        : roundQty(existing.beforeQty - existing.totalQty);
            } else {
                const stocks = item.product.productStocks || [];
                const beforeQty = roundQty(
                    stocks.find((s) => s.warehouseId === whId)?.quantity ?? 0
                );
                map.set(key, {
                    key,
                    name: item.product.name,
                    code: item.product.code,
                    unit: item.product.unit,
                    warehouseName: whName,
                    totalQty: qty,
                    beforeQty,
                    afterQty:
                        bt.direction === 'OUT'
                            ? roundQty(beforeQty + qty)
                            : roundQty(beforeQty - qty),
                });
            }
        }
        return Array.from(map.values());
    }, [bt]);

    // Editable item helpers
    const addEditItem = () => {
        setEditItems((prev) => [
            ...prev,
            {
                productId: '',
                warehouseId: defaultWarehouseId || (warehouses.find(w => w.isMain) || warehouses[0])?.id || '',
                quantity: 1,
                unitCost: 0,
                lotNo: '',
                notes: '',
            },
        ]);
    };

    const removeEditItem = (idx: number) => {
        if (editItems.length > 1) {
            setEditItems((prev) => prev.filter((_, i) => i !== idx));
        }
    };

    const updateEditItem = (
        idx: number,
        field: keyof EditableIncomingItem,
        value: string | number
    ) => {
        setEditItems((prev) =>
            prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it))
        );
    };

    const handleEditProductSelect = (
        idx: number,
        productId: string,
        product: BranchPickerProduct
    ) => {
        setEditItems((prev) =>
            prev.map((it, i) =>
                i === idx
                    ? {
                          ...it,
                          productId,
                          unitCost: Math.round((Number(product.cost) || 0) * 100) / 100,
                      }
                    : it
            )
        );
    };

    const pendingTotalCost = Math.round(
        editItems.reduce(
            (sum, it) => sum + roundQty(it.quantity || 0) * (Number(it.unitCost) || 0),
            0
        ) * 100
    ) / 100;

    const buildPendingIncomingPayload = () => {
        const validItems = editItems.filter(
            (i) => i.productId && i.warehouseId && roundQty(i.quantity) > 0
        );
        if (validItems.length === 0) return null;
        return {
            branchName: branchName.trim(),
            sourceTransferNo: sourceTransferNo.trim() || undefined,
            warehouseId: defaultWarehouseId,
            notes: notes.trim() || undefined,
            items: validItems.map((i) => ({
                productId: i.productId,
                warehouseId: i.warehouseId,
                quantity: i.quantity,
                ...(isAdmin ? { unitCost: i.unitCost } : {}),
                lotNo: i.lotNo.trim() || undefined,
                notes: i.notes.trim() || undefined,
            })),
        };
    };

    const buildPendingOutgoingPayload = () => {
        const validItems = editItems.filter(
            (i) => i.productId && roundQty(i.quantity) > 0
        );
        if (validItems.length === 0 || !defaultWarehouseId) return null;
        return {
            branchName: branchName.trim(),
            warehouseId: defaultWarehouseId,
            notes: notes.trim() || undefined,
            items: validItems.map((i) => ({
                productId: i.productId,
                quantity: i.quantity,
                ...(isAdmin ? { unitCost: i.unitCost } : {}),
                lotNo: i.lotNo.trim() || undefined,
                notes: i.notes.trim() || undefined,
            })),
        };
    };

    const handleSavePending = async () => {
        const outgoing = bt?.direction === 'OUT';
        if (!branchName.trim()) {
            showAlert(
                outgoing ? 'กรุณาระบุชื่อสาขาปลายทาง' : 'กรุณาระบุชื่อสาขาต้นทาง',
                'warning',
                'ข้อมูลไม่ครบ'
            );
            return;
        }
        if (outgoing) {
            const payload = buildPendingOutgoingPayload();
            if (!payload) {
                showAlert(
                    'กรุณาเลือกคลังต้นทาง เลือกสินค้า และระบุจำนวนมากกว่า 0 อย่างน้อย 1 รายการ',
                    'warning',
                    'ข้อมูลไม่ครบ'
                );
                return;
            }
            setSaving(true);
            try {
                await updateOutgoingBranchTransfer(id, payload);
                await loadDetail();
                showAlert('บันทึกการแก้ไขใบโอนออกเรียบร้อยแล้ว', 'success', 'สำเร็จ');
            } catch (err) {
                showAlert((err as Error).message || 'ไม่สามารถบันทึกได้', 'error', 'เกิดข้อผิดพลาด');
            } finally {
                setSaving(false);
            }
            return;
        }

        const payload = buildPendingIncomingPayload();
        if (!payload) {
            showAlert('กรุณาเลือกสินค้าและระบุจำนวนมากกว่า 0 อย่างน้อย 1 รายการ', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }
        setSaving(true);
        try {
            await updateIncomingBranchTransfer(id, payload);
            await loadDetail();
            showAlert('บันทึกการแก้ไขเรียบร้อยแล้ว', 'success', 'สำเร็จ');
        } catch (err) {
            showAlert((err as Error).message || 'ไม่สามารถบันทึกได้', 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setSaving(false);
        }
    };

    const handleApprovePending = async () => {
        const outgoing = bt?.direction === 'OUT';
        if (!branchName.trim()) {
            showAlert(
                outgoing ? 'กรุณาระบุชื่อสาขาปลายทาง' : 'กรุณาระบุชื่อสาขาต้นทาง',
                'warning',
                'ข้อมูลไม่ครบ'
            );
            setShowApprove(false);
            return;
        }

        if (outgoing) {
            const payload = buildPendingOutgoingPayload();
            if (!payload) {
                showAlert('กรุณาเพิ่มรายการสินค้าให้ครบถ้วนก่อนอนุมัติโอนออก', 'warning', 'ข้อมูลไม่ครบ');
                setShowApprove(false);
                return;
            }
            setActionLoading('approve');
            try {
                await updateOutgoingBranchTransfer(id, payload);
                await approveOutgoingBranchTransfer(id);
                setShowApprove(false);
                await loadDetail();
                router.refresh();
                showAlert(
                    `อนุมัติโอนสินค้า ${bt?.transferNumber} และตัดสต็อกออกจากคลังเรียบร้อยแล้ว`,
                    'success',
                    'อนุมัติโอนออกสำเร็จ'
                );
            } catch (err) {
                setShowApprove(false);
                showAlert((err as Error).message || 'ไม่สามารถอนุมัติได้', 'error', 'เกิดข้อผิดพลาด');
            } finally {
                setActionLoading('');
            }
            return;
        }

        const payload = buildPendingIncomingPayload();
        if (!payload) {
            showAlert('กรุณาเพิ่มรายการสินค้าให้ครบถ้วนก่อนอนุมัติ', 'warning', 'ข้อมูลไม่ครบ');
            setShowApprove(false);
            return;
        }
        setActionLoading('approve');
        try {
            await updateIncomingBranchTransfer(id, payload);
            await approveIncomingBranchTransfer(
                id,
                Object.keys(costMethodOverrides).length > 0 ? costMethodOverrides : undefined
            );
            setShowApprove(false);
            await loadDetail();
            router.refresh();
            showAlert(
                `อนุมัติรับโอนสินค้า ${bt?.transferNumber} เข้าคลังและอัปเดตสต็อกเรียบร้อยแล้ว`,
                'success',
                'อนุมัติสำเร็จ'
            );
        } catch (err) {
            setShowApprove(false);
            showAlert((err as Error).message || 'ไม่สามารถอนุมัติได้', 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setActionLoading('');
        }
    };

    const handleRejectPending = async () => {
        setActionLoading('reject');
        try {
            await rejectBranchTransfer(id);
            setShowReject(false);
            await loadDetail();
            router.refresh();
            showAlert(
                bt?.direction === 'OUT'
                    ? 'ปฏิเสธเอกสารโอนออกต่างสาขาเรียบร้อยแล้ว (สต็อกไม่ถูกตัด)'
                    : 'ปฏิเสธเอกสารรับโอนสาขาเรียบร้อยแล้ว',
                'success',
                'ดำเนินการแล้ว'
            );
        } catch (err) {
            setShowReject(false);
            showAlert((err as Error).message || 'ไม่สามารถปฏิเสธได้', 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setActionLoading('');
        }
    };

    const handleDeletePending = async () => {
        setActionLoading('delete');
        try {
            await deletePendingBranchTransfer(id);
            router.push('/transfers?tab=branch');
        } catch (err) {
            setShowDelete(false);
            showAlert((err as Error).message || 'ไม่สามารถลบได้', 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setActionLoading('');
        }
    };

    const handleCancelApproved = async () => {
        const trimmed = cancelReason.trim();
        if (!trimmed) {
            showAlert('กรุณาระบุเหตุผลการยกเลิกเอกสารโอนสาขา', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }
        setActionLoading('cancel');
        try {
            await cancelBranchTransfer(id, trimmed);
            setShowCancelModal(false);
            setCancelReason('');
            await loadDetail();
            router.refresh();
            showAlert(
                bt?.direction === 'OUT'
                    ? `ยกเลิกใบโอนสาขา ${bt.transferNumber} และคืนสต็อกกลับเข้าคลังเรียบร้อยแล้ว`
                    : `ยกเลิกเอกสารรับโอน ${bt?.transferNumber} และหักสต็อกออกจากคลังเรียบร้อยแล้ว`,
                'success',
                'ยกเลิกเอกสารสำเร็จ'
            );
        } catch (err) {
            showAlert((err as Error).message, 'error', 'เกิดข้อผิดพลาด');
        } finally {
            setActionLoading('');
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="w-8 h-8 border-4 border-teal-500 border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }
    if (!bt) {
        return <div className="text-center py-12 text-gray-400">ไม่พบเอกสารโอนสาขา</div>;
    }

    const isOut = bt.direction === 'OUT';
    const isCancelled = bt.status === 'CANCELLED';
    const isRejected = bt.status === 'REJECTED';
    const isVoided = isCancelled || isRejected;
    const totalQty = roundQty(bt.items.reduce((s, it) => s + Number(it.quantity || 0), 0));

    return (
        <div className="max-w-6xl mx-auto animate-fade-in">
            <button
                type="button"
                onClick={() => router.push('/transfers?tab=branch')}
                className="text-sm text-gray-500 hover:text-gray-700 mb-3 inline-flex items-center gap-1"
            >
                ← กลับรายการโอนย้ายต่างสาขา
            </button>

            <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <h1
                            className={`text-2xl font-bold ${
                                isVoided ? 'line-through text-gray-400' : 'text-gray-800'
                            }`}
                        >
                            {bt.transferNumber}
                        </h1>
                        <span
                            className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                                isOut
                                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                    : 'bg-teal-50 text-teal-700 border border-teal-200'
                            }`}
                        >
                            {isOut ? '📤 โอนออกไปสาขาอื่น' : '📥 รับโอนเข้าจากสาขาอื่น'}
                        </span>
                        <StatusBadge status={bt.status} />
                    </div>
                    <p className="text-xs sm:text-sm text-gray-500 mt-1">
                        {isOut
                            ? bt.status === 'PENDING'
                                ? `รออนุมัติตัดสต็อกออกจากคลัง ${bt.warehouse.name} → ส่งไปสาขา ${bt.branchName}`
                                : `ตัดสต็อกออกจากคลัง ${bt.warehouse.name} → ส่งไปสาขา ${bt.branchName}`
                            : bt.status === 'PENDING'
                              ? `รออนุมัติรับโอนจากสาขา ${bt.branchName} → เข้าคลัง ${bt.warehouse.name}`
                              : `รับโอนจากสาขา ${bt.branchName} → เข้าคลัง ${bt.warehouse.name}`}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {isOut && (
                        <a
                            href={`/api/branch-transfers/${bt.id}/export`}
                            className="px-3.5 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 font-medium text-sm transition-colors inline-flex items-center gap-1.5"
                        >
                            📥 ดาวน์โหลด Excel
                        </a>
                    )}
                    <button
                        type="button"
                        onClick={() => window.open(`/branch-transfer-print/${bt.id}`, '_blank')}
                        className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 font-medium text-sm transition-colors inline-flex items-center gap-1.5"
                    >
                        🖨️ พิมพ์ใบโอน A4
                    </button>
                    {bt.status === 'APPROVED' && isAdmin && (
                        <button
                            type="button"
                            onClick={() => {
                                setCancelReason('');
                                setShowCancelModal(true);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 font-medium text-sm transition-colors"
                        >
                            ❌ ยกเลิกเอกสาร
                        </button>
                    )}
                </div>
            </div>

            {/* Pending Approval Notice */}
            {isPending && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-5 flex items-start gap-3">
                    <span className="text-xl leading-none mt-0.5">⏳</span>
                    <div className="text-xs sm:text-sm text-amber-800">
                        <p className="font-bold">
                            {isOut
                                ? 'เอกสารโอนออกต่างสาขานี้อยู่ในสถานะรออนุมัติ'
                                : 'เอกสารรับโอนนี้อยู่ในสถานะรออนุมัติ'}
                        </p>
                        <p className="text-amber-700 mt-0.5">
                            {isOut ? (
                                <>
                                    สต็อกและต้นทุนสินค้ายังไม่ได้ถูกตัดออกจากคลัง ผู้ดูแลระบบ (ADMIN) สามารถตรวจสอบ แก้ไขรายการ/จำนวน/ต้นทุน และกด{' '}
                                    <strong>✅ อนุมัติโอนออก (ตัดสต็อก)</strong> ด้านล่างได้
                                </>
                            ) : (
                                <>
                                    สต็อกและต้นทุนสินค้ายังไม่ได้ถูกบวกเข้าคลัง ผู้ดูแลระบบ (ADMIN) สามารถตรวจสอบ แก้ไขต้นทุน/คลัง และกด{' '}
                                    <strong>✅ อนุมัติรับโอนเข้าคลัง</strong> ด้านล่างได้เหมือนใบรับสินค้า (GR)
                                </>
                            )}
                        </p>
                    </div>
                </div>
            )}

            {/* Cancellation Audit Banner */}
            {isCancelled && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-5 mb-6">
                    <div className="flex items-start gap-3">
                        <span className="text-xl leading-none mt-0.5">❌</span>
                        <div className="flex-1 space-y-2">
                            <h2 className="text-sm font-bold text-rose-800">
                                {isOut
                                    ? 'เอกสารโอนไปสาขาอื่นนี้ถูกยกเลิกและคืนสต็อกกลับเข้าคลังแล้ว'
                                    : 'เอกสารรับโอนเข้าสาขานี้ถูกยกเลิกและหักสต็อกคืนออกจากคลังแล้ว'}
                            </h2>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-rose-700 bg-white/70 rounded-lg p-3 border border-rose-100">
                                <div>
                                    <span className="text-rose-500">ผู้ยกเลิก (ADMIN):</span>{' '}
                                    <strong className="text-rose-900">{bt.cancelledBy?.name || '-'}</strong>
                                </div>
                                <div>
                                    <span className="text-rose-500">วัน-เวลาที่ยกเลิก:</span>{' '}
                                    <strong className="text-rose-900">
                                        {bt.cancelledAt ? formatDateTime(bt.cancelledAt) : '-'}
                                    </strong>
                                </div>
                                <div className="sm:col-span-2">
                                    <span className="text-rose-500">เหตุผลการยกเลิก:</span>{' '}
                                    <strong className="text-rose-900">{bt.cancelReason || '-'}</strong>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Document Header Card */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 mb-5 relative z-20">
                <h2 className="text-sm font-semibold text-gray-700 mb-4">ข้อมูลเอกสาร</h2>
                {isPendingOutgoing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="text-xs text-gray-500 mb-1 block">
                                จากคลังสินค้า (สาขานี้) *
                            </label>
                            <select
                                value={defaultWarehouseId}
                                onChange={(e) => {
                                    const nextWh = e.target.value;
                                    setDefaultWarehouseId(nextWh);
                                    setEditItems((curr) =>
                                        curr.map((it) => ({ ...it, warehouseId: nextWh }))
                                    );
                                }}
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                            >
                                {warehouses.map((w) => (
                                    <option key={w.id} value={w.id}>
                                        {w.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="text-xs text-gray-500 mb-1 block">
                                โอนไปสาขาปลายทาง *
                            </label>
                            <input
                                type="text"
                                value={branchName}
                                onChange={(e) => setBranchName(e.target.value)}
                                placeholder="เช่น สาขาหล่มเก่า, สาขาบึงสามพัน..."
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                        </div>
                        <div className="sm:col-span-2">
                            <label className="text-xs text-gray-500 mb-1 block">หมายเหตุ</label>
                            <input
                                type="text"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="หมายเหตุ (ถ้ามี)"
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                        </div>
                    </div>
                ) : isPendingIncoming ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="text-xs text-gray-500 mb-1 block">
                                รับโอนจากสาขาต้นทาง *
                            </label>
                            <input
                                type="text"
                                value={branchName}
                                onChange={(e) => setBranchName(e.target.value)}
                                placeholder="เช่น สาขาหล่มเก่า..."
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-teal-500 outline-none"
                            />
                        </div>
                        <div>
                            <label className="text-xs text-gray-500 mb-1 block">
                                คลังรับสินค้าหลัก *
                            </label>
                            <select
                                value={defaultWarehouseId}
                                onChange={(e) => {
                                    const prevWh = defaultWarehouseId;
                                    const nextWh = e.target.value;
                                    setDefaultWarehouseId(nextWh);
                                    setEditItems((curr) =>
                                        curr.map((it) =>
                                            it.warehouseId === prevWh ? { ...it, warehouseId: nextWh } : it
                                        )
                                    );
                                }}
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-teal-500 outline-none bg-white"
                            >
                                {warehouses.map((w) => (
                                    <option key={w.id} value={w.id}>
                                        {w.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="text-xs text-gray-500 mb-1 block">
                                เลขที่ใบโอนต้นทาง (อ้างอิง)
                            </label>
                            <input
                                type="text"
                                value={sourceTransferNo}
                                onChange={(e) => setSourceTransferNo(e.target.value)}
                                placeholder="BT-XXXX (ถ้ามี)"
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-teal-500 outline-none"
                            />
                        </div>
                        <div>
                            <label className="text-xs text-gray-500 mb-1 block">หมายเหตุ</label>
                            <input
                                type="text"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="หมายเหตุ (ถ้ามี)"
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-teal-500 outline-none"
                            />
                        </div>
                    </div>
                ) : (
                    <>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                            <div>
                                <p className="text-xs text-gray-500">
                                    {isOut ? 'สาขาปลายทาง' : 'รับจากสาขาต้นทาง'}
                                </p>
                                <p className="text-sm font-semibold text-gray-800">{bt.branchName}</p>
                                {bt.sourceTransferNo && (
                                    <p className="text-xs text-indigo-600 mt-0.5">
                                        อ้างอิง: {bt.sourceTransferNo}
                                    </p>
                                )}
                            </div>
                            <div>
                                <p className="text-xs text-gray-500">
                                    {isOut ? 'ตัดออกจากคลัง' : 'รับเข้าคลังหลัก'}
                                </p>
                                <p className="text-sm font-medium text-gray-800">{bt.warehouse.name}</p>
                            </div>
                            <div>
                                <p className="text-xs text-gray-500">ผู้ทำรายการ</p>
                                <p className="text-sm text-gray-800">{bt.createdBy.name}</p>
                            </div>
                            <div>
                                <p className="text-xs text-gray-500">วัน-เวลา</p>
                                <p className="text-sm text-gray-800">{formatDateTime(bt.createdAt)}</p>
                            </div>
                        </div>

                        {isAdmin && (
                            <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 bg-indigo-50/50 rounded-xl px-4 py-3">
                                <div>
                                    <p className="text-xs font-semibold text-indigo-900">
                                        💰 Log มูลค่าต้นทุนสินค้าที่
                                        {isOut ? 'โอนออกจากสาขานี้' : 'รับโอนเข้าสาขานี้'}
                                    </p>
                                    <p className="text-[11px] text-indigo-600">
                                        {isOut
                                            ? bt.status === 'APPROVED'
                                                ? 'ตัดมูลค่าต้นทุนออกจากสต็อกคงเหลือแล้ว โดยไม่นำไปหักเป็นขาดทุนในรายงาน P&L'
                                                : bt.status === 'CANCELLED'
                                                  ? 'เอกสารถูกยกเลิกและคืนสต็อกกลับเข้าคลังแล้ว'
                                                  : 'เอกสารถูกปฏิเสธ ไม่มีผลต่อสต็อกคงเหลือ'
                                            : bt.status === 'APPROVED'
                                              ? 'บวกเพิ่มเข้ามูลค่าสต็อกคงเหลือและอัปเดตต้นทุนสินค้าเรียบร้อยแล้ว'
                                              : bt.status === 'CANCELLED'
                                                ? 'เอกสารถูกยกเลิกและหักสต็อกออกจากคลังแล้ว'
                                                : 'เอกสารถูกปฏิเสธ ไม่มีผลต่อสต็อกคงเหลือ'}
                                    </p>
                                </div>
                                <div className="text-right">
                                    <span
                                        className={`text-xl font-bold tabular-nums ${
                                            isVoided ? 'line-through text-gray-400' : 'text-indigo-700'
                                        }`}
                                    >
                                        {formatCurrency(bt.totalAmount)}
                                    </span>
                                </div>
                            </div>
                        )}

                        {bt.notes && (
                            <div className="mt-4 pt-4 border-t border-gray-100">
                                <p className="text-xs text-gray-500">หมายเหตุ</p>
                                <p className="text-sm text-gray-800 whitespace-pre-wrap">{bt.notes}</p>
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Items Section */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 mb-6 relative z-10">
                <div className="px-4 sm:px-6 py-3.5 border-b border-gray-100 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-gray-800">
                        {isPending
                            ? isOut
                                ? `รายการสินค้าที่จะโอนออก (${editItems.length} รายการ)`
                                : `รายการสินค้าที่จะรับโอน (${editItems.length} รายการ)`
                            : `รายการสินค้า (${bt.items.length} รายการ • รวม ${totalQty.toLocaleString()} หน่วย)`}
                    </h2>
                    {isPending && (
                        <button
                            type="button"
                            onClick={addEditItem}
                            className={`text-xs font-medium flex items-center gap-1 ${
                                isOut
                                    ? 'text-indigo-600 hover:text-indigo-700'
                                    : 'text-teal-600 hover:text-teal-700'
                            }`}
                        >
                            <span className="text-lg leading-none">+</span> เพิ่มรายการ
                        </button>
                    )}
                </div>

                {isPending ? (
                    <>
                        <div className="divide-y divide-gray-100">
                            {editItems.map((item, idx) => {
                                const prodLookup =
                                    products.find((p) => p.id === item.productId) ||
                                    bt.items.find((i) => i.product.id === item.productId)?.product;
                                const savedMethod = prodLookup?.costMethod || 'AVG';
                                const currentMethod =
                                    costMethodOverrides[item.productId] ?? savedMethod;
                                const lineCost =
                                    Math.round(
                                        roundQty(item.quantity || 0) * (Number(item.unitCost) || 0) * 100
                                    ) / 100;
                                const availOutStock =
                                    isPendingOutgoing && prodLookup
                                        ? roundQty(
                                              prodLookup.productStocks?.find(
                                                  (s) => s.warehouseId === defaultWarehouseId
                                              )?.quantity ?? 0
                                          )
                                        : null;
                                const overOutStock =
                                    availOutStock !== null &&
                                    roundQty(item.quantity || 0) > availOutStock;

                                return (
                                    <div key={idx} className="p-4 sm:px-6 space-y-2.5">
                                        <div className="flex flex-wrap lg:flex-nowrap gap-3 items-end">
                                            <div className="w-full lg:flex-1 lg:min-w-0">
                                                <label className="text-xs text-gray-400 mb-1 block">
                                                    สินค้า
                                                    {isPendingOutgoing &&
                                                        prodLookup &&
                                                        availOutStock !== null && (
                                                            <span
                                                                className={`ml-2 font-medium ${
                                                                    overOutStock
                                                                        ? 'text-rose-600'
                                                                        : 'text-emerald-600'
                                                                }`}
                                                            >
                                                                (คงเหลือ{' '}
                                                                {availOutStock.toLocaleString()}{' '}
                                                                {prodLookup.unit})
                                                            </span>
                                                        )}
                                                </label>
                                                <BranchProductPicker
                                                    products={products}
                                                    value={item.productId}
                                                    stockWarehouseId={
                                                        isPendingOutgoing
                                                            ? defaultWarehouseId
                                                            : undefined
                                                    }
                                                    onChange={(pid, prod) =>
                                                        handleEditProductSelect(idx, pid, prod)
                                                    }
                                                />
                                            </div>
                                            {isPendingIncoming && (
                                                <div className="w-[calc(50%-6px)] sm:w-44 shrink-0">
                                                    <label className="text-xs text-gray-400 mb-1 block">
                                                        เข้าคลัง
                                                    </label>
                                                    <select
                                                        value={item.warehouseId}
                                                        onChange={(e) =>
                                                            updateEditItem(
                                                                idx,
                                                                'warehouseId',
                                                                e.target.value
                                                            )
                                                        }
                                                        className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-teal-500 outline-none bg-white"
                                                    >
                                                        {warehouses.map((w) => (
                                                            <option key={w.id} value={w.id}>
                                                                {w.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                            )}
                                            <div className="w-28 lg:w-32 shrink-0">
                                                <label className="text-xs text-gray-400 mb-1 block">
                                                    {isOut ? 'จำนวนที่โอน' : 'จำนวน'}
                                                </label>
                                                <input
                                                    type="number"
                                                    min={0.0001}
                                                    step="any"
                                                    value={item.quantity}
                                                    onFocus={(e) => e.target.select()}
                                                    onChange={(e) =>
                                                        updateEditItem(
                                                            idx,
                                                            'quantity',
                                                            parseFloat(e.target.value) || 0
                                                        )
                                                    }
                                                    className={`w-full px-3 py-2 rounded-xl border text-sm text-right tabular-nums outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                                        overOutStock
                                                            ? 'border-rose-400 text-rose-600 font-semibold focus:ring-2 focus:ring-rose-500'
                                                            : isOut
                                                              ? 'border-gray-200 focus:ring-2 focus:ring-indigo-500'
                                                              : 'border-gray-200 focus:ring-2 focus:ring-teal-500'
                                                    }`}
                                                />
                                            </div>
                                            {isAdmin && (
                                                <>
                                                    <div className="w-36 lg:w-40 shrink-0">
                                                        <label className="text-xs text-gray-400 mb-1 block">
                                                            ต้นทุนโอน/หน่วย
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            step="0.01"
                                                            value={item.unitCost}
                                                            onFocus={(e) => e.target.select()}
                                                            onChange={(e) =>
                                                                updateEditItem(
                                                                    idx,
                                                                    'unitCost',
                                                                    parseFloat(e.target.value) || 0
                                                                )
                                                            }
                                                            className={`w-full px-3 py-2 rounded-xl border border-gray-200 text-sm text-right tabular-nums font-medium outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                                                isOut
                                                                    ? 'focus:ring-2 focus:ring-indigo-500'
                                                                    : 'focus:ring-2 focus:ring-teal-500'
                                                            }`}
                                                        />
                                                    </div>
                                                    {isPendingIncoming && (
                                                        <div className="w-40 lg:w-44 shrink-0">
                                                            <label className="text-xs text-gray-400 mb-1 block">
                                                                วิธีอัปเดตต้นทุนสินค้า
                                                            </label>
                                                            <select
                                                                value={currentMethod}
                                                                onChange={(e) =>
                                                                    setCostMethodOverrides((prev) => ({
                                                                        ...prev,
                                                                        [item.productId]: e.target.value,
                                                                    }))
                                                                }
                                                                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-teal-500 outline-none bg-white"
                                                            >
                                                                <option value="AVG">📊 เฉลี่ยร่วมสต็อกเดิม</option>
                                                                <option value="LAST">🕐 ใช้ทุนรอบนี้ล่าสุด</option>
                                                                <option value="MANUAL">✏️ กำหนดเองตามนี้</option>
                                                                <option value="KEEP">🔒 คงต้นทุนเดิมไว้</option>
                                                            </select>
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                            <div className="flex items-end shrink-0">
                                                {editItems.length > 1 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => removeEditItem(idx)}
                                                        className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                                        title="ลบรายการ"
                                                    >
                                                        🗑️
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-gray-100 text-xs">
                                            <div className="flex items-center gap-1.5 w-44">
                                                <span className="shrink-0 text-gray-400 font-medium">
                                                    Lot:
                                                </span>
                                                <input
                                                    type="text"
                                                    value={item.lotNo}
                                                    onChange={(e) =>
                                                        updateEditItem(idx, 'lotNo', e.target.value)
                                                    }
                                                    placeholder="ถ้ามี"
                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs focus:ring-2 focus:ring-teal-500 outline-none"
                                                />
                                            </div>
                                            <div className="flex items-center gap-1.5 flex-1 min-w-[180px] max-w-md">
                                                <span className="shrink-0 text-gray-400 font-medium">
                                                    หมายเหตุ:
                                                </span>
                                                <input
                                                    type="text"
                                                    value={item.notes}
                                                    onChange={(e) =>
                                                        updateEditItem(idx, 'notes', e.target.value)
                                                    }
                                                    placeholder="หมายเหตุรายการ (ถ้ามี)"
                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs focus:ring-2 focus:ring-teal-500 outline-none"
                                                />
                                            </div>
                                            {isAdmin && (
                                                <div className="ml-auto text-right tabular-nums">
                                                    <span className="text-xs text-gray-400">
                                                        {isOut ? 'ต้นทุนออก: ' : 'รวมต้นทุน: '}
                                                    </span>
                                                    <span
                                                        className={`text-sm font-semibold ${
                                                            isOut ? 'text-indigo-700' : 'text-teal-700'
                                                        }`}
                                                    >
                                                        {formatCurrency(lineCost)}
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {isAdmin && (
                            <div className="bg-gray-50 border-t border-gray-200 px-4 sm:px-6 py-4 flex justify-end rounded-b-xl">
                                <div className="w-full sm:w-80 flex items-center justify-between">
                                    <span className="text-sm font-semibold text-gray-700">
                                        {isOut ? 'มูลค่าต้นทุนที่โอนออกรวม' : 'มูลค่าต้นทุนรับโอนรวม'}
                                    </span>
                                    <span
                                        className={`text-lg font-bold tabular-nums ${
                                            isOut ? 'text-indigo-700' : 'text-teal-600'
                                        }`}
                                    >
                                        {formatCurrency(pendingTotalCost)}
                                    </span>
                                </div>
                            </div>
                        )}
                    </>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead>
                                <tr className="bg-gray-50 border-b border-gray-100">
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">
                                        #
                                    </th>
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">
                                        สินค้า
                                    </th>
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">
                                        คลัง
                                    </th>
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">
                                        Lot / หมายเหตุ
                                    </th>
                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">
                                        จำนวน
                                    </th>
                                    {isAdmin && (
                                        <>
                                            <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">
                                                ต้นทุน/หน่วย
                                            </th>
                                            <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">
                                                ต้นทุนรวม
                                            </th>
                                        </>
                                    )}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {bt.items.map((item, idx) => (
                                    <tr key={item.id} className="hover:bg-gray-50">
                                        <td className="px-4 py-3 text-sm text-gray-500">{idx + 1}</td>
                                        <td className="px-4 py-3">
                                            <p
                                                className={`text-sm font-medium ${
                                                    isVoided ? 'line-through text-gray-400' : 'text-gray-800'
                                                }`}
                                            >
                                                {item.product.name}
                                            </p>
                                            <p className="text-xs font-mono text-gray-400">
                                                {item.product.code}
                                            </p>
                                        </td>
                                        <td className="px-4 py-3 text-sm text-gray-600">
                                            {item.warehouse?.name || bt.warehouse.name}
                                        </td>
                                        <td className="px-4 py-3 text-xs text-gray-500">
                                            {item.lotNo && <div>Lot: {item.lotNo}</div>}
                                            {item.notes && <div>{item.notes}</div>}
                                            {!item.lotNo && !item.notes && '-'}
                                        </td>
                                        <td
                                            className={`px-4 py-3 text-sm text-right font-medium whitespace-nowrap ${
                                                isVoided ? 'line-through text-gray-400' : 'text-gray-800'
                                            }`}
                                        >
                                            {item.quantity.toLocaleString()} {item.product.unit}
                                        </td>
                                        {isAdmin && (
                                            <>
                                                <td className="px-4 py-3 text-sm text-right text-gray-600 whitespace-nowrap tabular-nums">
                                                    {formatCurrency(item.unitCost)}
                                                </td>
                                                <td
                                                    className={`px-4 py-3 text-sm text-right font-semibold whitespace-nowrap tabular-nums ${
                                                        isVoided ? 'line-through text-gray-400' : 'text-indigo-700'
                                                    }`}
                                                >
                                                    {formatCurrency(item.totalCost)}
                                                </td>
                                            </>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                            {isAdmin && (
                                <tfoot>
                                    <tr className="bg-gray-50 border-t border-gray-200">
                                        <td
                                            colSpan={6}
                                            className="px-4 py-3 text-right text-sm font-semibold text-gray-700"
                                        >
                                            มูลค่าต้นทุนรวมทั้งหมด
                                        </td>
                                        <td className="px-4 py-3 text-right text-base font-bold text-indigo-700 whitespace-nowrap tabular-nums">
                                            {formatCurrency(bt.totalAmount)}
                                        </td>
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                )}
            </div>

            {/* Pending Approval Action Buttons (Identical UX to Goods Receive) */}
            {isPending && (
                <div className="space-y-3 mb-4">
                    <button
                        type="button"
                        onClick={handleSavePending}
                        disabled={saving || actionLoading !== ''}
                        className="w-full py-2.5 rounded-xl bg-blue-500 hover:bg-blue-600 text-white font-medium text-sm shadow-md shadow-blue-200 disabled:opacity-50 transition-colors"
                    >
                        {saving ? '💾 กำลังบันทึก...' : '💾 บันทึกการแก้ไข'}
                    </button>

                    {isAdmin && (
                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => setShowReject(true)}
                                disabled={actionLoading !== ''}
                                className="flex-1 py-2.5 rounded-xl border-2 border-red-200 text-red-600 font-medium text-sm hover:bg-red-50 disabled:opacity-50"
                            >
                                {actionLoading === 'reject' ? 'กำลังดำเนินการ...' : '❌ ปฏิเสธ'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowApprove(true)}
                                disabled={actionLoading !== ''}
                                className={`flex-1 py-2.5 rounded-xl text-white font-medium text-sm shadow-md disabled:opacity-50 ${
                                    isOut
                                        ? 'bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-600 hover:to-violet-700 shadow-indigo-200'
                                        : 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 shadow-emerald-200'
                                }`}
                            >
                                {actionLoading === 'approve'
                                    ? 'กำลังดำเนินการ...'
                                    : isOut
                                      ? '✅ อนุมัติโอนออก (ตัดสต็อก)'
                                      : '✅ อนุมัติรับโอนเข้าคลัง'}
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* Delete Button for PENDING or REJECTED documents */}
            {bt.status !== 'APPROVED' && bt.status !== 'CANCELLED' && (
                <div className="mb-6">
                    <button
                        type="button"
                        onClick={() => setShowDelete(true)}
                        disabled={actionLoading !== ''}
                        className="w-full py-2.5 rounded-xl border border-gray-200 text-gray-500 font-medium text-sm hover:bg-gray-50 hover:text-red-500 hover:border-red-200 disabled:opacity-50 transition-colors"
                    >
                        {actionLoading === 'delete' ? 'กำลังลบ...' : '🗑️ ลบรายการ'}
                    </button>
                </div>
            )}

            {/* Cancel Approved Modal */}
            {showCancelModal && isAdmin && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in">
                    <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
                        <div className="flex items-start justify-between gap-3 mb-4">
                            <div>
                                <h3 className="text-lg font-bold text-gray-800">
                                    ยืนยันการยกเลิกเอกสาร {bt.transferNumber}
                                </h3>
                                <p className="text-xs text-gray-500 mt-1">
                                    {isOut
                                        ? 'ระบบจะคืนสต็อกกลับเข้าคลังต้นทาง พร้อมบันทึกประวัติลง Stock Card'
                                        : 'ระบบจะหักสต็อกที่รับโอนเข้ามาออกจากคลัง พร้อมบันทึกประวัติลง Stock Card'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => !actionLoading && setShowCancelModal(false)}
                                className="text-gray-400 hover:text-gray-600 text-lg leading-none"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="border border-gray-200 rounded-xl overflow-hidden mb-4">
                            <table className="w-full text-xs">
                                <thead>
                                    <tr className="bg-gray-50 border-b border-gray-200 text-gray-600">
                                        <th className="px-3 py-2.5 text-left font-semibold">สินค้า</th>
                                        <th className="px-3 py-2.5 text-left font-semibold">คลัง</th>
                                        <th className="px-3 py-2.5 text-right font-semibold">จำนวน</th>
                                        <th className="px-3 py-2.5 text-right font-semibold">
                                            สต็อกก่อน → หลังยกเลิก
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {reversalPreview.map((row) => (
                                        <tr key={row.key}>
                                            <td className="px-3 py-2.5">
                                                <p className="font-medium text-gray-800">{row.name}</p>
                                                <p className="text-[11px] text-gray-400">{row.code}</p>
                                            </td>
                                            <td className="px-3 py-2.5 text-gray-600">
                                                {row.warehouseName}
                                            </td>
                                            <td className="px-3 py-2.5 text-right font-semibold text-gray-800">
                                                {row.totalQty.toLocaleString()} {row.unit}
                                            </td>
                                            <td className="px-3 py-2.5 text-right">
                                                <span className="text-gray-500">
                                                    {row.beforeQty.toLocaleString()}
                                                </span>
                                                <span className="mx-1 text-gray-400">→</span>
                                                <strong
                                                    className={
                                                        row.afterQty < 0
                                                            ? 'text-rose-600'
                                                            : 'text-emerald-600'
                                                    }
                                                >
                                                    {row.afterQty.toLocaleString()}
                                                </strong>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="mb-5">
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                                เหตุผลการยกเลิก <span className="text-rose-500">*</span>
                            </label>
                            <textarea
                                rows={3}
                                value={cancelReason}
                                onChange={(e) => setCancelReason(e.target.value)}
                                placeholder="เช่น คีย์จำนวนผิด, เลือกสาขาผิด, ยกเลิกการส่งของ..."
                                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-rose-500 focus:border-transparent outline-none text-sm resize-none"
                                disabled={actionLoading === 'cancel'}
                            />
                        </div>

                        <div className="flex justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={() => setShowCancelModal(false)}
                                disabled={actionLoading === 'cancel'}
                                className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-medium text-sm hover:bg-gray-50 disabled:opacity-50"
                            >
                                ปิด
                            </button>
                            <button
                                type="button"
                                onClick={handleCancelApproved}
                                disabled={actionLoading === 'cancel' || !cancelReason.trim()}
                                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-red-600 text-white font-medium text-sm hover:from-rose-600 hover:to-red-700 shadow-md shadow-rose-200 disabled:opacity-50"
                            >
                                {actionLoading === 'cancel'
                                    ? 'กำลังยกเลิก...'
                                    : 'ยืนยันยกเลิกเอกสาร'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <ConfirmModal
                isOpen={showApprove}
                onClose={() => setShowApprove(false)}
                onConfirm={handleApprovePending}
                title={
                    isOut
                        ? 'ยืนยันอนุมัติโอนสินค้าออกไปสาขาอื่น'
                        : 'ยืนยันอนุมัติรับโอนสินค้าเข้าคลัง'
                }
                message={
                    isOut
                        ? 'ระบบจะตรวจสอบสต็อกคงเหลือและตัดสต็อกออกจากคลังทันที ยืนยันอนุมัติโอนออกหรือไม่?'
                        : 'สินค้าจะถูกเพิ่มเข้าสต็อกคลังและอัปเดตต้นทุนทันที ยืนยันดำเนินการหรือไม่?'
                }
                confirmText={isOut ? 'อนุมัติโอนออก (ตัดสต็อก)' : 'อนุมัติรับโอน'}
                variant="success"
                loading={actionLoading === 'approve'}
            />
            <ConfirmModal
                isOpen={showReject}
                onClose={() => setShowReject(false)}
                onConfirm={handleRejectPending}
                title={isOut ? 'ยืนยันปฏิเสธเอกสารโอนออก' : 'ยืนยันปฏิเสธเอกสารรับโอน'}
                message={
                    isOut
                        ? 'ต้องการปฏิเสธเอกสารโอนสินค้าไปสาขาอื่นใบนี้ใช่หรือไม่? (สต็อกจะไม่ถูกตัด)'
                        : 'ต้องการปฏิเสธเอกสารรับโอนสินค้าจากสาขาอื่นใบนี้ใช่หรือไม่?'
                }
                confirmText="ปฏิเสธ"
                variant="danger"
                loading={actionLoading === 'reject'}
            />
            <ConfirmModal
                isOpen={showDelete}
                onClose={() => setShowDelete(false)}
                onConfirm={handleDeletePending}
                title="ยืนยันลบเอกสารโอนสาขา"
                message={`ต้องการลบ ${bt.transferNumber} ใช่หรือไม่? การดำเนินการนี้ไม่สามารถย้อนกลับได้`}
                confirmText="ลบ"
                variant="danger"
                loading={actionLoading === 'delete'}
            />
            <AlertModal
                open={alertModal.open}
                onClose={() => setAlertModal((prev) => ({ ...prev, open: false }))}
                message={alertModal.message}
                type={alertModal.type}
                title={alertModal.title || 'แจ้งเตือน'}
            />
        </div>
    );
}
