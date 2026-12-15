import Link from 'next/link';
import { Suspense } from 'react';
import DateRangeFilter from '@/components/DateRangeFilter';
import StatusBadge from '@/components/StatusBadge';
import Pagination from '@/components/Pagination';
import { formatDateTime } from '@/lib/utils';

export interface WarehouseTransferRow {
    id: string;
    transferNumber: string;
    status: string;
    cancelReason: string | null;
    cancelledAt: Date | null;
    createdAt: Date;
    fromWarehouse: { name: string };
    toWarehouse: { name: string };
    createdBy: { name: string };
    cancelledBy: { name: string } | null;
    _count: { items: number };
}

export default function WarehouseTransfersSection({
    transfers,
    page,
    totalPages,
    status,
    from,
    to,
    isAll = false,
}: {
    transfers: WarehouseTransferRow[];
    page: number;
    totalPages: number;
    status: string;
    from: string;
    to: string;
    isAll?: boolean;
}) {
    const buildUrl = (overrides: Record<string, string>) => {
        const p = new URLSearchParams();
        const vals: Record<string, string> = { page: String(page), status, from, to, ...(isAll ? { all: '1' } : {}), ...overrides };
        Object.entries(vals).forEach(([k, v]) => {
            if (v) p.set(k, v);
        });
        return `/transfers?${p.toString()}`;
    };

    return (
        <>
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 mb-4">
                <div className="flex flex-wrap items-end gap-3">
                    <div className="flex flex-wrap gap-2">
                        {[
                            { v: '', l: 'ทั้งหมด' },
                            { v: 'PENDING', l: 'รออนุมัติ' },
                            { v: 'APPROVED', l: 'อนุมัติแล้ว' },
                            { v: 'REJECTED', l: 'ปฏิเสธ' },
                            { v: 'CANCELLED', l: 'ยกเลิกแล้ว' },
                        ].map(f => (
                            <Link
                                key={f.v}
                                href={buildUrl({ status: f.v, page: '1' })}
                                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                                    status === f.v || (!status && !f.v)
                                        ? 'bg-emerald-500 text-white'
                                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                }`}
                            >
                                {f.l}
                            </Link>
                        ))}
                    </div>
                    <Suspense fallback={<div className="ml-auto h-9 w-64 bg-gray-100 rounded-lg animate-pulse" />}>
                        <DateRangeFilter defaultFrom={from} defaultTo={to} />
                    </Suspense>
                </div>
            </div>

            <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full">
                        <thead>
                            <tr className="bg-gray-50 border-b border-gray-100">
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">เลขที่</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">จาก</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">ไป</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">รายการ</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">สถานะ</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">สร้างโดย</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">วันที่</th>
                                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">จัดการ</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {transfers.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="px-4 py-12 text-center text-gray-400">
                                        ไม่พบรายการ
                                    </td>
                                </tr>
                            ) : (
                                transfers.map(tf => {
                                    const isCancelled = tf.status === 'CANCELLED';
                                    return (
                                        <tr key={tf.id} className={`hover:bg-gray-50 ${isCancelled ? 'bg-rose-50/30' : ''}`}>
                                            <td className="px-4 py-3">
                                                <Link
                                                    href={`/transfers/${tf.id}`}
                                                    className={`text-sm font-medium hover:underline ${
                                                        isCancelled ? 'line-through text-rose-500' : 'text-emerald-600'
                                                    }`}
                                                >
                                                    {tf.transferNumber}
                                                </Link>
                                                {isCancelled && tf.cancelReason && (
                                                    <p className="text-xs text-rose-500 mt-0.5 truncate max-w-[220px]" title={tf.cancelReason}>
                                                        เหตุผล: {tf.cancelReason}
                                                    </p>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-sm text-gray-800">{tf.fromWarehouse.name}</td>
                                            <td className="px-4 py-3 text-sm text-gray-800">{tf.toWarehouse.name}</td>
                                            <td className="px-4 py-3 text-sm text-gray-600">{tf._count.items} รายการ</td>
                                            <td className="px-4 py-3">
                                                <StatusBadge status={tf.status} />
                                                {isCancelled && tf.cancelledBy?.name && (
                                                    <p className="text-[11px] text-rose-500 mt-0.5">
                                                        ยกเลิกโดย {tf.cancelledBy.name}
                                                        {tf.cancelledAt ? ` (${formatDateTime(tf.cancelledAt)})` : ''}
                                                    </p>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-sm text-gray-600">{tf.createdBy.name}</td>
                                            <td className="px-4 py-3 text-sm text-gray-500">{formatDateTime(tf.createdAt)}</td>
                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                <div className="inline-flex items-center gap-2">
                                                    <Link
                                                        href={`/transfer-print/${tf.id}`}
                                                        target="_blank"
                                                        className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-medium transition-colors"
                                                    >
                                                        🖨️ พิมพ์
                                                    </Link>
                                                    <Link
                                                        href={`/transfers/${tf.id}`}
                                                        className="text-xs text-gray-500 hover:text-emerald-600 hover:underline"
                                                    >
                                                        รายละเอียด
                                                    </Link>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {totalPages > 1 && (
                    <Pagination
                        page={page}
                        totalPages={totalPages}
                        basePath="/transfers"
                        params={{
                            ...(status ? { status } : {}),
                            ...(from ? { from } : {}),
                            ...(to ? { to } : {}),
                            ...(isAll ? { all: '1' } : {}),
                        }}
                    />
                )}
            </div>
        </>
    );
}
