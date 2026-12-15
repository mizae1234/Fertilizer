import { getStockWithdrawals } from '@/app/actions/stock-withdrawals';
import { isServerAdmin } from '@/lib/server-auth';
import Link from 'next/link';
import { formatDateTime } from '@/lib/utils';
import { Suspense } from 'react';
import DateRangeFilter from '@/components/DateRangeFilter';
import PageHeader from '@/components/PageHeader';
import Pagination from '@/components/Pagination';
import StatusBadge from '@/components/StatusBadge';
import CancelWithdrawalButton from './[id]/CancelWithdrawalButton';

interface Props { searchParams: Promise<{ page?: string; search?: string; from?: string; to?: string; all?: string }> }

export default async function StockWithdrawalsPage({ searchParams }: Props) {
    const sp = await searchParams;
    const page = parseInt(sp.page || '1');
    const search = sp.search || '';
    const isAll = sp.all === '1';
    const defaultFrom = () => { const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10); };
    const from = isAll ? '' : (sp.from || (search ? '' : defaultFrom()));
    const to = isAll ? '' : (sp.to || '');

    const [{ records, totalPages, total }, isAdmin] = await Promise.all([
        getStockWithdrawals(page, from, to, search),
        isServerAdmin(),
    ]);

    const buildUrl = (params: Record<string, string>) => {
        const p = new URLSearchParams();
        const vals: Record<string, string> = { page: String(page), search, from, to, ...(isAll ? { all: '1' } : {}), ...params };
        Object.entries(vals).forEach(([k, v]) => { if (v) p.set(k, v); });
        return `/stock-withdrawals?${p.toString()}`;
    };

    return (
        <div className="animate-fade-in">
            <PageHeader
                title="📤 เบิกสินค้า"
                subtitle={`บันทึกการเบิกสินค้าออกจากคลัง (${total} รายการ)`}
                actions={
                    <Link href="/stock-withdrawals/new" className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 text-white font-medium text-sm hover:from-violet-600 hover:to-purple-600 shadow-md shadow-violet-200 text-center">
                        + สร้างใบเบิกสินค้า
                    </Link>
                }
            />

            {/* Filters */}
            <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 mb-4">
                <div className="flex flex-wrap items-end gap-3">
                    <form method="get" action="/stock-withdrawals" className="flex gap-2">
                        {isAll && <input type="hidden" name="all" value="1" />}
                        {from && <input type="hidden" name="from" value={from} />}
                        {to && <input type="hidden" name="to" value={to} />}
                        <input
                            type="text"
                            name="search"
                            defaultValue={search}
                            placeholder="🔍 ค้นหาเลขบิล, ผู้รับสินค้า, สินค้า..."
                            className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-violet-500 outline-none w-56 sm:w-64"
                        />
                        <button type="submit" className="px-3 py-1.5 rounded-lg bg-violet-500 text-white text-sm font-medium hover:bg-violet-600">
                            ค้นหา
                        </button>
                        {search && (
                            <a href={buildUrl({ search: '', page: '1' })} className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-600 text-sm font-medium hover:bg-gray-200">
                                ล้าง
                            </a>
                        )}
                    </form>
                    <Suspense fallback={<div className="ml-auto h-9 w-64 bg-gray-100 rounded-lg animate-pulse" />}>
                        <DateRangeFilter defaultFrom={from} defaultTo={to} />
                    </Suspense>
                </div>
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
                <table className="w-full">
                    <thead>
                        <tr className="bg-gray-50 border-b border-gray-100">
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">เลขที่</th>
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">ผู้รับสินค้า</th>
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">รายการ</th>
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">สถานะ</th>
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">สร้างโดย</th>
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">วันที่</th>
                            {isAdmin && <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">จัดการ</th>}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                        {records.length === 0 ? (
                            <tr><td colSpan={isAdmin ? 7 : 6} className="px-4 py-12 text-center text-gray-400">ไม่พบรายการ</td></tr>
                        ) : (
                            records.map(r => {
                                const isCancelled = r.status === 'CANCELLED';
                                return (
                                <tr key={r.id} className={`hover:bg-gray-50 ${isCancelled ? 'opacity-65 bg-gray-50/50' : ''}`}>
                                    <td className="px-4 py-3">
                                        <Link
                                            href={`/stock-withdrawals/${r.id}`}
                                            className={`text-sm font-medium hover:underline ${isCancelled ? 'text-gray-400 line-through' : 'text-violet-600'}`}
                                        >
                                            {r.withdrawalNumber}
                                        </Link>
                                    </td>
                                    <td className="px-4 py-3 text-sm text-gray-800">{r.requesterName}</td>
                                    <td className="px-4 py-3 text-sm text-gray-600">{r._count.items} รายการ</td>
                                    <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                                    <td className="px-4 py-3 text-sm text-gray-600">{r.createdBy.name}</td>
                                    <td className="px-4 py-3 text-sm text-gray-500">{formatDateTime(r.createdAt)}</td>
                                    {isAdmin && (
                                        <td className="px-4 py-3 text-right">
                                            {!isCancelled ? (
                                                <CancelWithdrawalButton
                                                    id={r.id}
                                                    withdrawalNumber={r.withdrawalNumber}
                                                    compact
                                                />
                                            ) : (
                                                <span className="text-xs text-gray-300">-</span>
                                            )}
                                        </td>
                                    )}
                                </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>

                {totalPages > 1 && (
                    <Pagination page={page} totalPages={totalPages} basePath="/stock-withdrawals" params={{ search, from, to, ...(isAll ? { all: '1' } : {}) }} />
                )}
            </div>

            {/* Mobile Card View */}
            <div className="md:hidden space-y-3">
                {records.length === 0 ? (
                    <div className="text-center py-12 text-gray-400 bg-white rounded-xl shadow-md border border-gray-100">ไม่พบรายการ</div>
                ) : (
                    records.map(r => {
                        const isCancelled = r.status === 'CANCELLED';
                        return (
                        <div key={r.id} className={`bg-white rounded-xl shadow-md border border-gray-100 p-4 ${isCancelled ? 'opacity-70' : ''}`}>
                            <Link href={`/stock-withdrawals/${r.id}`} className="block">
                                <div className="flex items-center justify-between mb-2">
                                    <span className={`text-sm font-semibold ${isCancelled ? 'text-gray-400 line-through' : 'text-violet-600'}`}>{r.withdrawalNumber}</span>
                                    <StatusBadge status={r.status} />
                                </div>
                                <p className="text-sm font-medium text-gray-800 mb-1">ผู้รับสินค้า: {r.requesterName}</p>
                                <div className="flex items-center justify-between text-xs text-gray-500">
                                    <span>{r._count.items} รายการ</span>
                                    <span>{formatDateTime(r.createdAt)}</span>
                                </div>
                            </Link>
                            {isAdmin && !isCancelled && (
                                <div className="mt-3 pt-2.5 border-t border-gray-100 flex justify-end">
                                    <CancelWithdrawalButton
                                        id={r.id}
                                        withdrawalNumber={r.withdrawalNumber}
                                        compact
                                    />
                                </div>
                            )}
                        </div>
                        );
                    })
                )}
                {totalPages > 1 && (
                    <Pagination page={page} totalPages={totalPages} basePath="/stock-withdrawals" params={{ search, from, to, ...(isAll ? { all: '1' } : {}) }} />
                )}
            </div>
        </div>
    );
}
