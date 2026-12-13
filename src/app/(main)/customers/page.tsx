import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import { Suspense } from 'react';
import CustomerFilter from './CustomerFilter';
import ExportCustomersButton from './ExportCustomersButton';
import PageHeader from '@/components/PageHeader';
import Pagination from '@/components/Pagination';
import DeleteButton from '@/components/DeleteButton';
import { deleteCustomer } from '@/app/actions/customers';
import { parseCustomerSearchTokens } from '@/lib/utils';

interface Props {
    searchParams: Promise<{ page?: string; search?: string; group?: string }>;
}

export default async function CustomersPage({ searchParams }: Props) {
    const sp = await searchParams;
    const page = parseInt(sp.page || '1');
    const search = sp.search || '';
    const groupFilter = sp.group || '';
    const tokens = parseCustomerSearchTokens(search);
    const perPage = 10;

    const where = {
        deletedAt: null,
        ...(tokens.length > 0
            ? {
                AND: tokens.map(token => {
                    const digits = token.replace(/\D/g, '');
                    return {
                        OR: [
                            { name: { contains: token, mode: 'insensitive' as const } },
                            { phone: { contains: token } },
                            ...(digits.length >= 3 && digits !== token ? [{ phone: { contains: digits } }] : []),
                        ],
                    };
                }),
            }
            : {}),
        ...(groupFilter ? { customerGroupId: groupFilter } : {}),
    };

    const [customers, total, customerGroups] = await Promise.all([
        prisma.customer.findMany({
            where,
            include: { customerGroup: { select: { name: true } } },
            skip: (page - 1) * perPage,
            take: perPage,
            orderBy: { createdAt: 'desc' },
        }),
        prisma.customer.count({ where }),
        prisma.customerGroup.findMany({
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
        }),
    ]);

    const totalPages = Math.ceil(total / perPage);

    return (
        <div className="animate-fade-in">
            <PageHeader
                title="ลูกค้า"
                subtitle={`จัดการข้อมูลลูกค้า (${total} ราย)`}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <Suspense fallback={null}>
                            <ExportCustomersButton />
                        </Suspense>
                        <Link href="/customers/new" className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-medium text-sm hover:from-emerald-600 hover:to-teal-600 shadow-md shadow-emerald-200">
                            + ลงทะเบียนลูกค้า
                        </Link>
                    </div>
                }
            />

            <Suspense fallback={<div className="mb-4 h-11 bg-gray-100 rounded-xl animate-pulse" />}>
                <CustomerFilter customerGroups={customerGroups} />
            </Suspense>

            <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
                <table className="w-full">
                    <thead>
                        <tr className="bg-gray-50 border-b border-gray-100">
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">ชื่อ</th>
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">เบอร์โทร</th>
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">กลุ่ม</th>
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">แต้มสะสม</th>
                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">วันที่สมัคร</th>
                            <th className="px-4 py-3"></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                        {customers.length === 0 ? (
                            <tr><td colSpan={6} className="px-4 py-12 text-center text-gray-400">ไม่พบลูกค้า</td></tr>
                        ) : (
                            customers.map((c) => (
                                <tr key={c.id} className="hover:bg-gray-50">
                                    <td className="px-4 py-3 text-sm font-medium text-gray-800">{c.name}</td>
                                    <td className="px-4 py-3 text-sm text-gray-600">{c.phone}</td>
                                    <td className="px-4 py-3">
                                        <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700">
                                            {c.customerGroup.name}
                                        </span>
                                    </td>
                                    <td className="px-4 py-3 text-sm font-semibold text-emerald-600">{c.totalPoints.toLocaleString()}</td>
                                    <td className="px-4 py-3 text-sm text-gray-500">{new Date(c.createdAt).toLocaleDateString('th-TH')}</td>
                                    <td className="px-4 py-3">
                                        <div className="flex items-center gap-2">
                                            <Link href={`/customers/${c.id}`} className="text-xs text-emerald-600 hover:underline">ดูรายละเอียด</Link>
                                            <span className="text-gray-300">|</span>
                                            <DeleteButton id={c.id} name={c.name} entityLabel="ลูกค้า" deleteAction={deleteCustomer} />
                                        </div>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>

                {totalPages > 1 && (
                    <Pagination
                        page={page}
                        totalPages={totalPages}
                        basePath="/customers"
                        params={{
                            ...(search ? { search } : {}),
                            ...(groupFilter ? { group: groupFilter } : {}),
                        }}
                    />
                )}
            </div>
        </div>
    );
}
