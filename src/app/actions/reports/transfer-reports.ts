'use server';

import { prisma } from '@/lib/prisma';
import { isServerAdmin } from '@/lib/server-auth';
import { getDateRange } from './utils';
import { roundQty } from '@/lib/utils';

export interface TransferReportParams {
    dateFrom?: string;
    dateTo?: string;
    mode?: 'branch' | 'warehouse';
    direction?: '' | 'OUT' | 'IN';
    status?: string;
    search?: string;
    page?: number;
    exportAll?: boolean;
}

export async function getTransferReport(params: TransferReportParams) {
    if (!(await isServerAdmin())) {
        throw new Error('ไม่มีสิทธิ์เข้าถึงข้อมูล (เฉพาะผู้ดูแลระบบ ADMIN เท่านั้น)');
    }

    const mode = params.mode || 'branch';
    const page = Math.max(1, params.page || 1);
    const perPage = 15;
    const search = (params.search || '').trim();
    const status = (params.status || '').trim();
    const direction = params.direction || '';
    const dateRange = getDateRange(params.dateFrom, params.dateTo);

    if (mode === 'branch') {
        const baseDateWhere: Record<string, unknown> = {
            deletedAt: null,
            ...(dateRange ? { createdAt: dateRange } : {}),
        };

        const where: Record<string, unknown> = {
            ...baseDateWhere,
            ...(status ? { status } : {}),
            ...(direction ? { direction } : {}),
        };

        if (search) {
            const tokens = search.split(/\s+/).filter(Boolean);
            where.AND = tokens.map(tok => ({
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

        const [records, total, outAgg, inAgg] = await Promise.all([
            prisma.branchTransfer.findMany({
                where,
                include: {
                    warehouse: { select: { name: true } },
                    createdBy: { select: { name: true } },
                    cancelledBy: { select: { name: true } },
                    items: {
                        include: {
                            product: { select: { code: true, name: true, unit: true } },
                        },
                    },
                },
                orderBy: { createdAt: 'desc' },
                ...(params.exportAll ? {} : { skip: (page - 1) * perPage, take: perPage }),
            }),
            prisma.branchTransfer.count({ where }),
            prisma.branchTransfer.aggregate({
                where: { ...where, direction: 'OUT', status: 'APPROVED' },
                _sum: { totalAmount: true },
                _count: true,
            }),
            prisma.branchTransfer.aggregate({
                where: { ...where, direction: 'IN', status: 'APPROVED' },
                _sum: { totalAmount: true },
                _count: true,
            }),
        ]);

        const totalOutCost = Number(outAgg._sum.totalAmount || 0);
        const totalInCost = Number(inAgg._sum.totalAmount || 0);

        return {
            mode: 'branch' as const,
            total,
            totalPages: params.exportAll ? 1 : Math.ceil(total / perPage),
            branchSummary: {
                outCount: outAgg._count,
                totalOutCost,
                inCount: inAgg._count,
                totalInCost,
                netStockCostDelta: Math.round((totalInCost - totalOutCost) * 100) / 100,
            },
            branchRecords: records.map(r => ({
                id: r.id,
                transferNumber: r.transferNumber,
                direction: r.direction as 'OUT' | 'IN',
                branchName: r.branchName,
                sourceTransferNo: r.sourceTransferNo,
                warehouseName: r.warehouse.name,
                status: r.status,
                totalAmount: Number(r.totalAmount),
                notes: r.notes,
                createdByName: r.createdBy.name,
                cancelledByName: r.cancelledBy?.name || null,
                cancelReason: r.cancelReason,
                createdAt: r.createdAt.toISOString(),
                totalQty: roundQty(r.items.reduce((s, it) => s + Number(it.quantity || 0), 0)),
                items: r.items.map(it => ({
                    id: it.id,
                    productCode: it.product.code,
                    productName: it.product.name,
                    unit: it.product.unit,
                    quantity: it.quantity,
                    unitCost: Number(it.unitCost),
                    totalCost: Number(it.totalCost),
                    lotNo: it.lotNo,
                    notes: it.notes,
                })),
            })),
        };
    }

    // Mode: Intra-branch Warehouse Transfers (StockTransfer)
    const whWhere: Record<string, unknown> = {
        deletedAt: null,
        ...(status ? { status } : {}),
        ...(dateRange ? { createdAt: dateRange } : {}),
    };

    if (search) {
        const tokens = search.split(/\s+/).filter(Boolean);
        whWhere.AND = tokens.map(tok => ({
            OR: [
                { transferNumber: { contains: tok, mode: 'insensitive' } },
                { fromWarehouse: { name: { contains: tok, mode: 'insensitive' } } },
                { toWarehouse: { name: { contains: tok, mode: 'insensitive' } } },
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

    const [whRecords, total, approvedCount, pendingCount, cancelledCount] = await Promise.all([
        prisma.stockTransfer.findMany({
            where: whWhere,
            include: {
                fromWarehouse: { select: { name: true } },
                toWarehouse: { select: { name: true } },
                createdBy: { select: { name: true } },
                cancelledBy: { select: { name: true } },
                items: {
                    include: {
                        product: { select: { code: true, name: true, unit: true, cost: true } },
                    },
                },
            },
            orderBy: { createdAt: 'desc' },
            ...(params.exportAll ? {} : { skip: (page - 1) * perPage, take: perPage }),
        }),
        prisma.stockTransfer.count({ where: whWhere }),
        prisma.stockTransfer.count({ where: { ...whWhere, status: 'APPROVED' } }),
        prisma.stockTransfer.count({ where: { ...whWhere, status: 'PENDING' } }),
        prisma.stockTransfer.count({ where: { ...whWhere, status: 'CANCELLED' } }),
    ]);

    return {
        mode: 'warehouse' as const,
        total,
        totalPages: params.exportAll ? 1 : Math.ceil(total / perPage),
        warehouseSummary: {
            totalDocs: total,
            approvedCount,
            pendingCount,
            cancelledCount,
        },
        warehouseRecords: whRecords.map(tf => ({
            id: tf.id,
            transferNumber: tf.transferNumber,
            fromWarehouseName: tf.fromWarehouse.name,
            toWarehouseName: tf.toWarehouse.name,
            status: tf.status,
            notes: tf.notes,
            createdByName: tf.createdBy.name,
            cancelledByName: tf.cancelledBy?.name || null,
            cancelReason: tf.cancelReason,
            createdAt: tf.createdAt.toISOString(),
            totalQty: roundQty(tf.items.reduce((s, it) => s + Number(it.quantity || 0), 0)),
            items: tf.items.map(it => ({
                id: it.id,
                productCode: it.product.code,
                productName: it.product.name,
                unit: it.product.unit,
                quantity: it.quantity,
                estimatedUnitCost: Number(it.product.cost || 0),
            })),
        })),
    };
}
