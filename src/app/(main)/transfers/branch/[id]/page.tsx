'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { cancelBranchTransfer } from '@/app/actions/branch-transfers';
import StatusBadge from '@/components/StatusBadge';
import AlertModal from '@/components/AlertModal';
import { formatCurrency, formatDateTime, roundQty } from '@/lib/utils';
import { useUser } from '@/hooks/useUser';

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
            productStocks?: { warehouseId: string; quantity: number }[];
        };
        warehouse: { id: string; name: string };
    }[];
}

export default function BranchTransferDetailPage() {
    const params = useParams();
    const router = useRouter();
    const user = useUser();
    const isAdmin = user?.role === 'ADMIN';

    const [bt, setBt] = useState<BranchTransferDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState(false);
    const [showCancelModal, setShowCancelModal] = useState(false);
    const [cancelReason, setCancelReason] = useState('');
    const [alertModal, setAlertModal] = useState<{
        open: boolean;
        message: string;
        type: 'error' | 'success' | 'warning';
        title?: string;
    }>({ open: false, message: '', type: 'error' });

    const loadDetail = useCallback(async () => {
        try {
            const res = await fetch(`/api/branch-transfers/${params.id}`, { cache: 'no-store' });
            if (!res.ok) {
                setBt(null);
                return;
            }
            const data = await res.json();
            setBt(data);
        } finally {
            setLoading(false);
        }
    }, [params.id]);

    useEffect(() => {
        loadDetail();
    }, [loadDetail]);

    const reversalPreview = useMemo(() => {
        if (!bt) return [];
        const map = new Map<
            string,
            {
                productId: string;
                name: string;
                code: string;
                unit: string;
                totalQty: number;
                beforeQty: number;
                afterQty: number;
            }
        >();

        for (const item of bt.items) {
            const pid = item.product.id;
            const qty = roundQty(item.quantity);
            const existing = map.get(pid);
            if (existing) {
                existing.totalQty = roundQty(existing.totalQty + qty);
                existing.afterQty =
                    bt.direction === 'OUT'
                        ? roundQty(existing.beforeQty + existing.totalQty)
                        : roundQty(existing.beforeQty - existing.totalQty);
            } else {
                const stocks = item.product.productStocks || [];
                const beforeQty = roundQty(
                    stocks.find(s => s.warehouseId === bt.warehouse.id)?.quantity ?? 0
                );
                map.set(pid, {
                    productId: pid,
                    name: item.product.name,
                    code: item.product.code,
                    unit: item.product.unit,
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

    const handleCancel = async () => {
        const trimmed = cancelReason.trim();
        if (!trimmed) {
            setAlertModal({
                open: true,
                message: 'กรุณาระบุเหตุผลการยกเลิกเอกสารโอนสาขา',
                type: 'warning',
                title: 'ข้อมูลไม่ครบ',
            });
            return;
        }
        setActionLoading(true);
        try {
            await cancelBranchTransfer(params.id as string, trimmed);
            setShowCancelModal(false);
            setCancelReason('');
            await loadDetail();
            router.refresh();
            setAlertModal({
                open: true,
                message:
                    bt?.direction === 'OUT'
                        ? `ยกเลิกใบโอนสาขา ${bt.transferNumber} และคืนสต็อกกลับเข้าคลัง ${bt.warehouse.name} เรียบร้อยแล้ว`
                        : `ยกเลิกเอกสารรับโอน ${bt?.transferNumber} และหักสต็อกออกจากคลัง ${bt?.warehouse.name} เรียบร้อยแล้ว`,
                type: 'success',
                title: 'ยกเลิกเอกสารสำเร็จ',
            });
        } catch (err) {
            setAlertModal({
                open: true,
                message: (err as Error).message,
                type: 'error',
                title: 'เกิดข้อผิดพลาด',
            });
        } finally {
            setActionLoading(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="text-gray-400">กำลังโหลด...</div>
            </div>
        );
    }
    if (!bt) {
        return <div className="text-center py-12 text-gray-400">ไม่พบเอกสารโอนสาขา</div>;
    }

    const isOut = bt.direction === 'OUT';
    const isCancelled = bt.status === 'CANCELLED';
    const totalQty = roundQty(bt.items.reduce((s, it) => s + Number(it.quantity || 0), 0));

    return (
        <div className="max-w-4xl mx-auto animate-fade-in">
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
                                isCancelled ? 'line-through text-gray-400' : 'text-gray-800'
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
                            ? `ตัดสต็อกออกจากคลัง ${bt.warehouse.name} → ส่งไปสาขา ${bt.branchName}`
                            : `รับโอนจากสาขา ${bt.branchName} → เข้าคลัง ${bt.warehouse.name}`}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <a
                        href={`/api/branch-transfers/${bt.id}/export`}
                        className="px-3.5 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 font-medium text-sm transition-colors inline-flex items-center gap-1.5"
                    >
                        📥 ดาวน์โหลด Excel (Import สาขาอื่น)
                    </a>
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

            {/* Document & Cost Log Summary */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-6 mb-6">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div>
                        <p className="text-xs text-gray-500">{isOut ? 'สาขาปลายทาง' : 'รับจากสาขาต้นทาง'}</p>
                        <p className="text-sm font-semibold text-gray-800">{bt.branchName}</p>
                        {bt.sourceTransferNo && (
                            <p className="text-xs text-indigo-600 mt-0.5">อ้างอิง: {bt.sourceTransferNo}</p>
                        )}
                    </div>
                    <div>
                        <p className="text-xs text-gray-500">{isOut ? 'ตัดออกจากคลัง' : 'รับเข้าคลัง'}</p>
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
                                💰 Log มูลค่าต้นทุนสินค้าที่{isOut ? 'โอนออกจากสาขานี้' : 'รับโอนเข้าสาขานี้'}
                            </p>
                            <p className="text-[11px] text-indigo-600">
                                {isOut
                                    ? 'ตัดมูลค่าต้นทุนออกจากสต็อกคงเหลือแล้ว โดยไม่นำไปหักเป็นขาดทุนในรายงาน P&L'
                                    : 'บวกเพิ่มเข้ามูลค่าสต็อกคงเหลือและอัปเดตต้นทุนสินค้าเรียบร้อยแล้ว'}
                            </p>
                        </div>
                        <div className="text-right">
                            <span
                                className={`text-xl font-bold ${
                                    isCancelled ? 'line-through text-gray-400' : 'text-indigo-700'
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
            </div>

            {/* Items Table with Cost Log */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden mb-6">
                <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
                    <h2 className="font-semibold text-gray-800">
                        รายการสินค้า ({bt.items.length} รายการ • รวม {totalQty.toLocaleString()} หน่วย)
                    </h2>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full">
                        <thead>
                            <tr className="bg-gray-50 border-b border-gray-100">
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">#</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">สินค้า</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Lot / หมายเหตุ</th>
                                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">จำนวน</th>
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
                                                isCancelled ? 'line-through text-gray-400' : 'text-gray-800'
                                            }`}
                                        >
                                            {item.product.name}
                                        </p>
                                        <p className="text-xs font-mono text-gray-400">{item.product.code}</p>
                                    </td>
                                    <td className="px-4 py-3 text-xs text-gray-500">
                                        {item.lotNo && <div>Lot: {item.lotNo}</div>}
                                        {item.notes && <div>{item.notes}</div>}
                                        {!item.lotNo && !item.notes && '-'}
                                    </td>
                                    <td
                                        className={`px-4 py-3 text-sm text-right font-medium whitespace-nowrap ${
                                            isCancelled ? 'line-through text-gray-400' : 'text-gray-800'
                                        }`}
                                    >
                                        {item.quantity.toLocaleString()} {item.product.unit}
                                    </td>
                                    {isAdmin && (
                                        <>
                                            <td className="px-4 py-3 text-sm text-right text-gray-600 whitespace-nowrap">
                                                {formatCurrency(item.unitCost)}
                                            </td>
                                            <td
                                                className={`px-4 py-3 text-sm text-right font-semibold whitespace-nowrap ${
                                                    isCancelled ? 'line-through text-gray-400' : 'text-indigo-700'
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
                                    <td colSpan={5} className="px-4 py-3 text-right text-sm font-semibold text-gray-700">
                                        มูลค่าต้นทุนรวมทั้งหมด
                                    </td>
                                    <td className="px-4 py-3 text-right text-base font-bold text-indigo-700 whitespace-nowrap">
                                        {formatCurrency(bt.totalAmount)}
                                    </td>
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            </div>

            {/* Cancel Modal */}
            {showCancelModal && isAdmin && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in">
                    <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
                        <div className="flex items-start justify-between gap-3 mb-4">
                            <div>
                                <h3 className="text-lg font-bold text-gray-800">
                                    ยืนยันการยกเลิกเอกสาร {bt.transferNumber}
                                </h3>
                                <p className="text-xs text-gray-500 mt-1">
                                    {isOut ? (
                                        <>
                                            ระบบจะคืนสต็อกกลับเข้าคลัง <strong>{bt.warehouse.name}</strong> พร้อมบันทึกประวัติลง Stock Card
                                        </>
                                    ) : (
                                        <>
                                            ระบบจะหักสต็อกที่รับโอนเข้ามาออกจากคลัง <strong>{bt.warehouse.name}</strong> พร้อมบันทึกประวัติลง Stock Card
                                        </>
                                    )}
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
                                        <th className="px-3 py-2.5 text-right font-semibold">จำนวน</th>
                                        <th className="px-3 py-2.5 text-right font-semibold">
                                            สต็อกคลัง ({bt.warehouse.name}) ก่อน → หลังยกเลิก
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {reversalPreview.map(row => (
                                        <tr key={row.productId}>
                                            <td className="px-3 py-2.5">
                                                <p className="font-medium text-gray-800">{row.name}</p>
                                                <p className="text-[11px] text-gray-400">{row.code}</p>
                                            </td>
                                            <td className="px-3 py-2.5 text-right font-semibold text-gray-800">
                                                {row.totalQty.toLocaleString()} {row.unit}
                                            </td>
                                            <td className="px-3 py-2.5 text-right">
                                                <span className="text-gray-500">{row.beforeQty.toLocaleString()}</span>
                                                <span className="mx-1 text-gray-400">→</span>
                                                <strong className={row.afterQty < 0 ? 'text-rose-600' : 'text-emerald-600'}>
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
                                onChange={e => setCancelReason(e.target.value)}
                                placeholder="เช่น คีย์จำนวนผิด, เลือกสาขาผิด, ยกเลิกการส่งของ..."
                                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-rose-500 focus:border-transparent outline-none text-sm resize-none"
                                disabled={actionLoading}
                            />
                        </div>

                        <div className="flex justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={() => setShowCancelModal(false)}
                                disabled={actionLoading}
                                className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-medium text-sm hover:bg-gray-50 disabled:opacity-50"
                            >
                                ปิด
                            </button>
                            <button
                                type="button"
                                onClick={handleCancel}
                                disabled={actionLoading || !cancelReason.trim()}
                                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-red-600 text-white font-medium text-sm hover:from-rose-600 hover:to-red-700 shadow-md shadow-rose-200 disabled:opacity-50"
                            >
                                {actionLoading ? 'กำลังยกเลิก...' : 'ยืนยันยกเลิกเอกสาร'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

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
