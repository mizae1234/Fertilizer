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
    const perPage = 20;
    const search = (params.search || '').trim();
    const status = (params.status || '').trim();
    const direction = params.direction || '';
    const dateRange = getDateRange(params.dateFrom, params.dateTo);

    if (mode === 'branch') {
        const docBaseWhere: Record<string, unknown> = {
            deletedAt: null,
            ...(dateRange ? { createdAt: dateRange } : {}),
            ...(status ? { status } : {}),
            ...(direction ? { direction } : {}),
        };

        const docKpiWhere: Record<string, unknown> = { ...docBaseWhere };
        const itemWhere: Record<string, unknown> = {
            branchTransfer: docBaseWhere,
        };

        if (search) {
            const tokens = search.split(/\s+/).filter(Boolean);
            docKpiWhere.AND = tokens.map(tok => ({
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

            itemWhere.AND = tokens.map(tok => ({
                OR: [
                    { branchTransfer: { transferNumber: { contains: tok, mode: 'insensitive' } } },
                    { branchTransfer: { branchName: { contains: tok, mode: 'insensitive' } } },
                    { branchTransfer: { sourceTransferNo: { contains: tok, mode: 'insensitive' } } },
                    { branchTransfer: { notes: { contains: tok, mode: 'insensitive' } } },
                    { product: { name: { contains: tok, mode: 'insensitive' } } },
                    { product: { code: { contains: tok, mode: 'insensitive' } } },
                ],
            }));
        }

        const [itemRecords, totalItems, outAgg, inAgg] = await Promise.all([
            prisma.branchTransferItem.findMany({
                where: itemWhere,
                include: {
                    product: { select: { code: true, name: true, unit: true } },
                    warehouse: { select: { name: true } },
                    branchTransfer: {
                        include: {
                            warehouse: { select: { name: true } },
                            createdBy: { select: { name: true } },
                            cancelledBy: { select: { name: true } },
                        },
                    },
                },
                orderBy: [
                    { branchTransfer: { createdAt: 'desc' } },
                    { id: 'asc' },
                ],
                ...(params.exportAll ? {} : { skip: (page - 1) * perPage, take: perPage }),
            }),
            prisma.branchTransferItem.count({ where: itemWhere }),
            prisma.branchTransfer.aggregate({
                where: { ...docKpiWhere, direction: 'OUT', status: 'APPROVED' },
                _sum: { totalAmount: true },
                _count: true,
            }),
            prisma.branchTransfer.aggregate({
                where: { ...docKpiWhere, direction: 'IN', status: 'APPROVED' },
                _sum: { totalAmount: true },
                _count: true,
            }),
        ]);

        const totalOutCost = Number(outAgg._sum.totalAmount || 0);
        const totalInCost = Number(inAgg._sum.totalAmount || 0);

        return {
            mode: 'branch' as const,
            total: totalItems,
            totalPages: params.exportAll ? 1 : Math.max(1, Math.ceil(totalItems / perPage)),
            branchSummary: {
                outCount: outAgg._count,
                totalOutCost,
                inCount: inAgg._count,
                totalInCost,
                netStockCostDelta: Math.round((totalInCost - totalOutCost) * 100) / 100,
            },
            branchItems: itemRecords.map(it => {
                const doc = it.branchTransfer;
                return {
                    itemId: it.id,
                    transferId: doc.id,
                    transferNumber: doc.transferNumber,
                    direction: doc.direction as 'OUT' | 'IN',
                    branchName: doc.branchName,
                    sourceTransferNo: doc.sourceTransferNo,
                    warehouseName: it.warehouse?.name || doc.warehouse.name,
                    status: doc.status,
                    notes: doc.notes,
                    createdByName: doc.createdBy.name,
                    cancelledByName: doc.cancelledBy?.name || null,
                    cancelReason: doc.cancelReason,
                    createdAt: doc.createdAt.toISOString(),
                    productCode: it.product.code,
                    productName: it.product.name,
                    unit: it.product.unit,
                    quantity: roundQty(it.quantity),
                    unitCost: Number(it.unitCost),
                    totalCost: Number(it.totalCost),
                    lotNo: it.lotNo,
                    itemNotes: it.notes,
                };
            }),
        };
    }

    // Mode: Intra-branch Warehouse Transfers (StockTransfer) — flat item rows
    const whDocBaseWhere: Record<string, unknown> = {
        deletedAt: null,
        ...(status ? { status } : {}),
        ...(dateRange ? { createdAt: dateRange } : {}),
    };
    const whDocKpiWhere: Record<string, unknown> = { ...whDocBaseWhere };
    const whItemWhere: Record<string, unknown> = {
        stockTransfer: whDocBaseWhere,
    };

    if (search) {
        const tokens = search.split(/\s+/).filter(Boolean);
        whDocKpiWhere.AND = tokens.map(tok => ({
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

        whItemWhere.AND = tokens.map(tok => ({
            OR: [
                { stockTransfer: { transferNumber: { contains: tok, mode: 'insensitive' } } },
                { stockTransfer: { fromWarehouse: { name: { contains: tok, mode: 'insensitive' } } } },
                { stockTransfer: { toWarehouse: { name: { contains: tok, mode: 'insensitive' } } } },
                { stockTransfer: { notes: { contains: tok, mode: 'insensitive' } } },
                { product: { name: { contains: tok, mode: 'insensitive' } } },
                { product: { code: { contains: tok, mode: 'insensitive' } } },
            ],
        }));
    }

    const [whItemRecords, totalItems, totalDocs, approvedCount, pendingCount, cancelledCount] = await Promise.all([
        prisma.stockTransferItem.findMany({
            where: whItemWhere,
            include: {
                product: { select: { code: true, name: true, unit: true, cost: true } },
                stockTransfer: {
                    include: {
                        fromWarehouse: { select: { name: true } },
                        toWarehouse: { select: { name: true } },
                        createdBy: { select: { name: true } },
                        cancelledBy: { select: { name: true } },
                    },
                },
            },
            orderBy: [
                { stockTransfer: { createdAt: 'desc' } },
                { id: 'asc' },
            ],
            ...(params.exportAll ? {} : { skip: (page - 1) * perPage, take: perPage }),
        }),
        prisma.stockTransferItem.count({ where: whItemWhere }),
        prisma.stockTransfer.count({ where: whDocKpiWhere }),
        prisma.stockTransfer.count({ where: { ...whDocKpiWhere, status: 'APPROVED' } }),
        prisma.stockTransfer.count({ where: { ...whDocKpiWhere, status: 'PENDING' } }),
        prisma.stockTransfer.count({ where: { ...whDocKpiWhere, status: 'CANCELLED' } }),
    ]);

    return {
        mode: 'warehouse' as const,
        total: totalItems,
        totalPages: params.exportAll ? 1 : Math.max(1, Math.ceil(totalItems / perPage)),
        warehouseSummary: {
            totalDocs,
            approvedCount,
            pendingCount,
            cancelledCount,
        },
        warehouseItems: whItemRecords.map(it => {
            const tf = it.stockTransfer;
            return {
                itemId: it.id,
                transferId: tf.id,
                transferNumber: tf.transferNumber,
                fromWarehouseName: tf.fromWarehouse.name,
                toWarehouseName: tf.toWarehouse.name,
                status: tf.status,
                notes: tf.notes,
                createdByName: tf.createdBy.name,
                cancelledByName: tf.cancelledBy?.name || null,
                cancelReason: tf.cancelReason,
                createdAt: tf.createdAt.toISOString(),
                productCode: it.product.code,
                productName: it.product.name,
                unit: it.product.unit,
                quantity: roundQty(it.quantity),
                estimatedUnitCost: Number(it.product.cost || 0),
            };
        }),
    };
}
