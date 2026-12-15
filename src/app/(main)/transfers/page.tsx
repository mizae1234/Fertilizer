import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import PageHeader from '@/components/PageHeader';
import { isServerAdmin } from '@/lib/server-auth';
import WarehouseTransfersSection from '@/components/transfers/WarehouseTransfersSection';
import BranchTransfersSection from '@/components/transfers/BranchTransfersSection';

interface Props {
    searchParams: Promise<{
        tab?: string;
        page?: string;
        status?: string;
        direction?: string;
        search?: string;
        from?: string;
        to?: string;
        all?: string;
    }>;
}

export default async function TransfersPage({ searchParams }: Props) {
    const sp = await searchParams;
    const isBranchTab = sp.tab === 'branch';
    const page = parseInt(sp.page || '1');
    const status = sp.status || '';
    const direction = sp.direction || '';
    const search = (sp.search || '').trim();
    const isAll = sp.all === '1';
    const defaultFrom = () => {
        const d = new Date();
        d.setDate(d.getDate() - 7);
        return d.toISOString().slice(0, 10);
    };
    const from = isAll ? '' : (sp.from ?? (search ? '' : defaultFrom()));
    const to = isAll ? '' : (sp.to || '');
    const perPage = 10;
    const adminUser = await isServerAdmin();

    if (isBranchTab) {
        const btWhere: Record<string, unknown> = { deletedAt: null };
        if (status) btWhere.status = status;
        if (direction) btWhere.direction = direction;
        if (from || to) {
            btWhere.createdAt = {};
            if (from) (btWhere.createdAt as Record<string, unknown>).gte = new Date(from);
            if (to) (btWhere.createdAt as Record<string, unknown>).lte = new Date(to + 'T23:59:59');
        }
        if (search) {
            const tokens = search.split(/\s+/).filter(Boolean);
            btWhere.AND = tokens.map(tok => ({
                OR: [
                    { transferNumber: { contains: tok, mode: 'insensitive' } },
                    { branchName: { contains: tok, mode: 'insensitive' } },
                    { sourceTransferNo: { contains: tok, mode: 'insensitive' } },
                    { notes: { contains: tok, mode: 'insensitive' } },
                    {
                        items: {
                            some: {
                                product: {
                                    OR: [
                                        { name: { contains: tok, mode: 'insensitive' } },
                                        { code: { contains: tok, mode: 'insensitive' } },
                                    ],
                                },
                            },
                        },
                    },
                ],
            }));
        }

        const [branchTransfers, total, outCostAgg, inCostAgg] = await Promise.all([
            prisma.branchTransfer.findMany({
                where: btWhere,
                include: {
                    warehouse: { select: { name: true } },
                    createdBy: { select: { name: true } },
                    _count: { select: { items: true } },
                },
                skip: (page - 1) * perPage,
                take: perPage,
                orderBy: { createdAt: 'desc' },
            }),
            prisma.branchTransfer.count({ where: btWhere }),
            prisma.branchTransfer.aggregate({
                where: { ...btWhere, direction: 'OUT', status: 'APPROVED' },
                _sum: { totalAmount: true },
            }),
            prisma.branchTransfer.aggregate({
                where: { ...btWhere, direction: 'IN', status: 'APPROVED' },
                _sum: { totalAmount: true },
            }),
        ]);

        return (
            <div className="animate-fade-in">
                <PageHeader
                    title="โอนสินค้า"
                    subtitle="จัดการเอกสารโอนสินค้าระหว่างคลัง และโอนย้ายระหว่างสาขา"
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            <Link
                                href="/transfers/branch/receive"
                                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-teal-500 to-emerald-600 text-white font-medium text-sm hover:from-teal-600 hover:to-emerald-700 shadow-md shadow-teal-200 inline-flex items-center gap-1.5"
                            >
                                📥 + รับโอนจากสาขาอื่น
                            </Link>
                            <Link
                                href="/transfers/branch/new"
                                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 text-white font-medium text-sm hover:from-indigo-600 hover:to-violet-700 shadow-md shadow-indigo-200 inline-flex items-center gap-1.5"
                            >
                                📤 + โอนไปสาขาอื่น
                            </Link>
                        </div>
                    }
                />

                <div className="flex flex-wrap gap-2 mb-4">
                    <Link
                        href="/transfers"
                        className="px-4 py-2.5 rounded-xl text-sm font-semibold border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 transition-colors"
                    >
                        🔄 โอนระหว่างคลัง (ในสาขา)
                    </Link>
                    <Link
                        href="/transfers?tab=branch"
                        className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 text-white shadow-sm"
                    >
                        🏢 โอนย้ายต่างสาขา (โอนออก / รับโอนเข้า)
                    </Link>
                </div>

                <BranchTransfersSection
                    branchTransfers={branchTransfers}
                    adminUser={adminUser}
                    totalOutCost={Number(outCostAgg._sum.totalAmount || 0)}
                    totalInCost={Number(inCostAgg._sum.totalAmount || 0)}
                    page={page}
                    totalPages={Math.ceil(total / perPage)}
                    status={status}
                    direction={direction}
                    search={search}
                    from={from}
                    to={to}
                    isAll={isAll}
                />
            </div>
        );
    }

    const where: Record<string, unknown> = { deletedAt: null };
    if (status) where.status = status;
    if (from || to) {
        where.createdAt = {};
        if (from) (where.createdAt as Record<string, unknown>).gte = new Date(from);
        if (to) (where.createdAt as Record<string, unknown>).lte = new Date(to + 'T23:59:59');
    }

    const [transfers, total] = await Promise.all([
        prisma.stockTransfer.findMany({
            where,
            include: {
                fromWarehouse: { select: { name: true } },
                toWarehouse: { select: { name: true } },
                createdBy: { select: { name: true } },
                cancelledBy: { select: { name: true } },
                _count: { select: { items: true } },
            },
            skip: (page - 1) * perPage,
            take: perPage,
            orderBy: { createdAt: 'desc' },
        }),
        prisma.stockTransfer.count({ where }),
    ]);

    return (
        <div className="animate-fade-in">
            <PageHeader
                title="โอนสินค้า"
                subtitle="จัดการเอกสารโอนสินค้าระหว่างคลัง และโอนย้ายระหว่างสาขา"
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <Link
                            href="/transfers?tab=branch"
                            className="px-4 py-2.5 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 font-medium text-sm hover:bg-indigo-100 transition-colors"
                        >
                            🏢 โอนย้ายต่างสาขา
                        </Link>
                        <Link
                            href="/transfers/new"
                            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-medium text-sm hover:from-emerald-600 hover:to-teal-600 shadow-md shadow-emerald-200"
                        >
                            + สร้างใบโอนคลัง
                        </Link>
                    </div>
                }
            />

            <div className="flex flex-wrap gap-2 mb-4">
                <Link
                    href="/transfers"
                    className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-emerald-600 text-white shadow-sm"
                >
                    🔄 โอนระหว่างคลัง (ในสาขา)
                </Link>
                <Link
                    href="/transfers?tab=branch"
                    className="px-4 py-2.5 rounded-xl text-sm font-semibold border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 transition-colors"
                >
                    🏢 โอนย้ายต่างสาขา (โอนออก / รับโอนเข้า)
                </Link>
            </div>

            <WarehouseTransfersSection
                transfers={transfers}
                page={page}
                totalPages={Math.ceil(total / perPage)}
                status={status}
                from={from}
                to={to}
                isAll={isAll}
            />
        </div>
    );
}
