import Link from 'next/link';
import { Suspense } from 'react';
import DateRangeFilter from '@/components/DateRangeFilter';
import StatusBadge from '@/components/StatusBadge';
import Pagination from '@/components/Pagination';
import { formatCurrency, formatDateTime } from '@/lib/utils';

export interface BranchTransferRow {
    id: string;
    transferNumber: string;
    direction: string;
    branchName: string;
    sourceTransferNo: string | null;
    status: string;
    totalAmount: unknown;
    createdAt: Date;
    warehouse: { name: string };
    createdBy: { name: string };
    _count: { items: number };
}

export default function BranchTransfersSection({
    branchTransfers,
    adminUser,
    totalOutCost,
    totalInCost,
    page,
    totalPages,
    status,
    direction,
    search,
    from,
    to,
    isAll = false,
}: {
    branchTransfers: BranchTransferRow[];
    adminUser: boolean;
    totalOutCost: number;
    totalInCost: number;
    page: number;
    totalPages: number;
    status: string;
    direction: string;
    search: string;
    from: string;
    to: string;
    isAll?: boolean;
}) {
    const buildBtUrl = (overrides: Record<string, string>) => {
        const p = new URLSearchParams();
        const vals: Record<string, string> = {
            tab: 'branch',
            page: String(page),
            status,
            direction,
            search,
            from,
            to,
            ...(isAll ? { all: '1' } : {}),
            ...overrides,
        };
        Object.entries(vals).forEach(([k, v]) => {
            if (v) p.set(k, v);
        });
        return `/transfers?${p.toString()}`;
    };

    return (
        <>
            {adminUser && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                    <div className="bg-white rounded-xl border border-indigo-100 shadow-sm p-4 flex items-center justify-between">
                        <div>
                            <p className="text-xs font-semibold text-indigo-600">
                                📤 มูลค่าต้นทุนโอนออกต่างสาขา (ตามช่วงที่เลือก)
                            </p>
                            <p className="text-[11px] text-gray-400 mt-0.5">
                                ตัดออกจากมูลค่าสต็อกคลังเมื่ออนุมัติโอนออกแล้ว (ไม่หักขาดทุนใน P&amp;L)
                            </p>
                        </div>
                        <p className="text-lg font-bold text-indigo-700">{formatCurrency(totalOutCost)}</p>
                    </div>
                    <div className="bg-white rounded-xl border border-teal-100 shadow-sm p-4 flex items-center justify-between">
                        <div>
                            <p className="text-xs font-semibold text-teal-600">
                                📥 มูลค่าต้นทุนรับโอนเข้าจากสาขาอื่น (ตามช่วงที่เลือก)
                            </p>
                            <p className="text-[11px] text-gray-400 mt-0.5">
                                บวกเข้ามูลค่าสต็อกคลังเมื่ออนุมัติรับโอนเข้าแล้ว
                            </p>
                        </div>
                        <p className="text-lg font-bold text-teal-700">{formatCurrency(totalInCost)}</p>
                    </div>
                </div>
            )}

            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 mb-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                    {[
                        { v: '', l: 'ทุกประเภท' },
                        { v: 'OUT', l: '📤 โอนออกไปสาขาอื่น' },
                        { v: 'IN', l: '📥 รับโอนเข้าสาขา' },
                    ].map(d => (
                        <Link
                            key={d.v}
                            href={buildBtUrl({ direction: d.v, page: '1' })}
                            className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium ${
                                direction === d.v || (!direction && !d.v)
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                            }`}
                        >
                            {d.l}
                        </Link>
                    ))}
                    <span className="text-gray-300 mx-1">|</span>
                    {[
                        { v: '', l: 'ทุกสถานะ' },
                        { v: 'PENDING', l: 'รออนุมัติ' },
                        { v: 'APPROVED', l: 'อนุมัติแล้ว' },
                        { v: 'REJECTED', l: 'ปฏิเสธ' },
                        { v: 'CANCELLED', l: 'ยกเลิกแล้ว' },
                    ].map(f => (
                        <Link
                            key={f.v}
                            href={buildBtUrl({ status: f.v, page: '1' })}
                            className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium ${
                                status === f.v || (!status && !f.v)
                                    ? 'bg-emerald-500 text-white'
                                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                            }`}
                        >
                            {f.l}
                        </Link>
                    ))}
                </div>

                <div className="flex flex-wrap items-end gap-3">
                    <form method="get" action="/transfers" className="flex gap-2">
                        <input type="hidden" name="tab" value="branch" />
                        {isAll && <input type="hidden" name="all" value="1" />}
                        {direction && <input type="hidden" name="direction" value={direction} />}
                        {status && <input type="hidden" name="status" value={status} />}
                        {from && <input type="hidden" name="from" value={from} />}
                        {to && <input type="hidden" name="to" value={to} />}
                        <input
                            type="text"
                            name="search"
                            defaultValue={search}
                            placeholder="🔍 ค้นหาเลขที่ BT, ชื่อสาขา, สินค้า..."
                            className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-indigo-500 outline-none w-56 sm:w-64"
                        />
                        <button
                            type="submit"
                            className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
                        >
                            ค้นหา
                        </button>
                        {search && (
                            <Link
                                href={buildBtUrl({ search: '', page: '1' })}
                                className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-600 text-sm font-medium hover:bg-gray-200"
                            >
                                ล้าง
                            </Link>
                        )}
                    </form>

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
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">ประเภท</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">สาขา</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">คลังสินค้า</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">รายการ</th>
                                {adminUser && (
                                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">
                                        มูลค่าต้นทุน
                                    </th>
                                )}
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">สถานะ</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">ผู้ทำรายการ</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">วันที่</th>
                                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">จัดการ</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {branchTransfers.length === 0 ? (
                                <tr>
                                    <td colSpan={adminUser ? 10 : 9} className="px-4 py-12 text-center text-gray-400">
                                        ยังไม่มีรายการโอนย้ายต่างสาขา
                                    </td>
                                </tr>
                            ) : (
                                branchTransfers.map(bt => {
                                    const isCancelled = bt.status === 'CANCELLED';
                                    const isRejected = bt.status === 'REJECTED';
                                    const isVoided = isCancelled || isRejected;
                                    const isOut = bt.direction === 'OUT';
                                    return (
                                        <tr key={bt.id} className={`hover:bg-gray-50 ${isVoided ? 'bg-rose-50/30' : ''}`}>
                                            <td className="px-4 py-3">
                                                <Link
                                                    href={`/transfers/branch/${bt.id}`}
                                                    className={`text-sm font-medium hover:underline ${
                                                        isVoided ? 'line-through text-rose-500' : 'text-indigo-600'
                                                    }`}
                                                >
                                                    {bt.transferNumber}
                                                </Link>
                                                {bt.sourceTransferNo && (
                                                    <p className="text-[11px] text-gray-400">อ้างอิง: {bt.sourceTransferNo}</p>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                <span
                                                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${
                                                        isOut ? 'bg-indigo-50 text-indigo-700' : 'bg-teal-50 text-teal-700'
                                                    }`}
                                                >
                                                    {isOut ? '📤 โอนออก' : '📥 รับโอนเข้า'}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-sm font-medium text-gray-800">{bt.branchName}</td>
                                            <td className="px-4 py-3 text-sm text-gray-600">{bt.warehouse.name}</td>
                                            <td className="px-4 py-3 text-sm text-gray-600">{bt._count.items} รายการ</td>
                                            {adminUser && (
                                                <td
                                                    className={`px-4 py-3 text-sm text-right font-semibold whitespace-nowrap ${
                                                        isVoided
                                                            ? 'line-through text-gray-400'
                                                            : isOut
                                                              ? 'text-indigo-700'
                                                              : 'text-teal-700'
                                                    }`}
                                                >
                                                    {formatCurrency(Number(bt.totalAmount))}
                                                </td>
                                            )}
                                            <td className="px-4 py-3">
                                                <StatusBadge status={bt.status} />
                                            </td>
                                            <td className="px-4 py-3 text-sm text-gray-600">{bt.createdBy.name}</td>
                                            <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">
                                                {formatDateTime(bt.createdAt)}
                                            </td>
                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                <div className="inline-flex items-center gap-1.5">
                                                    {bt.status === 'PENDING' && adminUser && (
                                                        <Link
                                                            href={`/transfers/branch/${bt.id}`}
                                                            className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 hover:bg-amber-100 text-xs font-semibold transition-colors"
                                                        >
                                                            ✅ ตรวจ/อนุมัติ
                                                        </Link>
                                                    )}
                                                    {isOut && (
                                                        <a
                                                            href={`/api/branch-transfers/${bt.id}/export`}
                                                            className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-medium transition-colors"
                                                        >
                                                            📥 Excel
                                                        </a>
                                                    )}
                                                    <Link
                                                        href={`/branch-transfer-print/${bt.id}`}
                                                        target="_blank"
                                                        className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-medium transition-colors"
                                                    >
                                                        🖨️ พิมพ์
                                                    </Link>
                                                    <Link
                                                        href={`/transfers/branch/${bt.id}`}
                                                        className="text-xs text-gray-500 hover:text-indigo-600 hover:underline ml-1"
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
                            tab: 'branch',
                            ...(status ? { status } : {}),
                            ...(direction ? { direction } : {}),
                            ...(search ? { search } : {}),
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
