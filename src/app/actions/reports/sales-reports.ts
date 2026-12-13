'use server';

import { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { getDateRange } from './utils';
import { isServerAdmin } from '@/lib/server-auth';
import { roundQty } from '@/lib/utils';

// ==================== SALES REPORTS ====================

export async function getSalesOverview(dateFrom?: string, dateTo?: string) {
    if (!(await isServerAdmin())) {
        throw new Error('ไม่มีสิทธิ์เข้าถึงข้อมูล');
    }
    const dateRange = getDateRange(dateFrom, dateTo);

    const where = {
        status: 'APPROVED' as const,
        deletedAt: null,
        ...(dateRange ? { createdAt: dateRange } : {}),
    };

    const startDateFilter = dateFrom
        ? Prisma.sql`AND s."createdAt" >= ${new Date(dateFrom)}`
        : Prisma.empty;
    const endDateObj = dateTo ? new Date(dateTo) : null;
    if (endDateObj) endDateObj.setHours(23, 59, 59, 999);
    const endDateFilter = endDateObj
        ? Prisma.sql`AND s."createdAt" <= ${endDateObj}`
        : Prisma.empty;

    const [totalSales, salesByWarehouse, dailySales, paymentSales] = await Promise.all([
        prisma.sale.aggregate({
            where,
            _sum: { totalAmount: true, vatAmount: true },
            _count: true,
        }),

        prisma.$queryRaw<
            { warehouseId: string; totalAmount: number; billCount: number; itemCount: number }[]
        >(Prisma.sql`
            SELECT
                si."warehouseId" AS "warehouseId",
                COALESCE(SUM(si."totalPrice"::numeric), 0)::float8 AS "totalAmount",
                COUNT(DISTINCT si."saleId")::int AS "billCount",
                COUNT(*)::int AS "itemCount"
            FROM "SaleItem" si
            INNER JOIN "Sale" s ON s.id = si."saleId"
            WHERE s.status = 'APPROVED'
              AND s."deletedAt" IS NULL
              ${startDateFilter}
              ${endDateFilter}
            GROUP BY si."warehouseId"
        `),

        prisma.$queryRaw<{ date: Date | string; total: number; count: number }[]>(Prisma.sql`
            SELECT
                DATE(s."createdAt") AS date,
                COALESCE(SUM(s."totalAmount"::numeric), 0)::float8 AS total,
                COUNT(*)::int AS count
            FROM "Sale" s
            WHERE s.status = 'APPROVED'
              AND s."deletedAt" IS NULL
              ${startDateFilter}
              ${endDateFilter}
            GROUP BY DATE(s."createdAt")
            ORDER BY date ASC
        `),

        prisma.sale.findMany({
            where,
            select: {
                totalAmount: true,
                paymentMethod: true,
                payments: true,
            },
        }),
    ]);

    let cashTotal = 0, cashCount = 0;
    let transferTotal = 0, transferCount = 0;
    let chequeTotal = 0, chequeCount = 0;
    let creditTotal = 0, creditCount = 0;

    for (const sale of paymentSales) {
        const amt = Number(sale.totalAmount);
        if (sale.payments && typeof sale.payments === 'object' && Array.isArray(sale.payments)) {
            let hasCash = false, hasTransfer = false, hasCheque = false, hasCredit = false;
            for (const p of sale.payments as { method: string; amount: number }[]) {
                const pAmt = Number(p.amount);
                switch (p.method) {
                    case 'CASH': cashTotal += pAmt; hasCash = true; break;
                    case 'TRANSFER': transferTotal += pAmt; hasTransfer = true; break;
                    case 'CHEQUE': chequeTotal += pAmt; hasCheque = true; break;
                    case 'CREDIT': creditTotal += pAmt; hasCredit = true; break;
                    default: cashTotal += pAmt; hasCash = true;
                }
            }
            if (hasCash) cashCount++;
            if (hasTransfer) transferCount++;
            if (hasCheque) chequeCount++;
            if (hasCredit) creditCount++;
        } else {
            switch (sale.paymentMethod) {
                case 'CASH': cashTotal += amt; cashCount++; break;
                case 'TRANSFER': transferTotal += amt; transferCount++; break;
                case 'CHEQUE': chequeTotal += amt; chequeCount++; break;
                case 'CREDIT': creditTotal += amt; creditCount++; break;
                default: cashTotal += amt; cashCount++;
            }
        }
    }

    const warehouseIds = salesByWarehouse.map(s => s.warehouseId);
    const warehouses = warehouseIds.length > 0
        ? await prisma.warehouse.findMany({
            where: { id: { in: warehouseIds } },
            select: { id: true, name: true },
        })
        : [];
    const warehouseMap = new Map(warehouses.map(w => [w.id, w.name]));

    const grossTotalAmount = Number(totalSales._sum.totalAmount || 0);
    const totalVatAmount = Math.round(Number(totalSales._sum.vatAmount || 0) * 100) / 100;
    const netBeforeVatAmount = Math.max(0, Math.round((grossTotalAmount - totalVatAmount) * 100) / 100);

    return {
        totalAmount: grossTotalAmount,
        vatTotal: totalVatAmount,
        netBeforeVat: netBeforeVatAmount,
        totalCount: totalSales._count || 0,
        byWarehouse: salesByWarehouse.map(s => ({
            warehouseId: s.warehouseId,
            warehouseName: warehouseMap.get(s.warehouseId) || 'ไม่ระบุ',
            totalAmount: Number(s.totalAmount || 0),
            count: Number(s.billCount || 0),
            billCount: Number(s.billCount || 0),
            itemCount: Number(s.itemCount || 0),
        })),
        byPaymentMethod: {
            cash: { total: cashTotal, count: cashCount },
            transfer: { total: transferTotal, count: transferCount },
            cheque: { total: chequeTotal, count: chequeCount },
            credit: { total: creditTotal, count: creditCount },
        },
        dailySales: dailySales.map(d => ({
            date: new Date(d.date).toISOString().split('T')[0],
            total: Number(d.total),
            count: Number(d.count),
        })),
    };
}

export async function getSalesDetail(dateFrom?: string, dateTo?: string) {
    if (!(await isServerAdmin())) {
        throw new Error('ไม่มีสิทธิ์เข้าถึงข้อมูล');
    }
    const dateRange = getDateRange(dateFrom, dateTo);
    const sales = await prisma.sale.findMany({
        where: {
            status: 'APPROVED',
            deletedAt: null,
            ...(dateRange ? { createdAt: dateRange } : {}),
        },
        select: {
            id: true,
            saleNumber: true,
            totalAmount: true,
            vatRate: true,
            vatAmount: true,
            paymentMethod: true,
            createdAt: true,
            customer: { select: { name: true } },
            items: {
                select: {
                    id: true,
                    quantity: true,
                    unitPrice: true,
                    totalPrice: true,
                    product: { select: { name: true, code: true } },
                    warehouse: { select: { name: true } },
                },
            },
            saleReturns: {
                select: { items: { select: { saleItemId: true, quantity: true } } },
            },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
    });

    return sales.map(s => {
        // Build returned quantity map
        const retMap = new Map<string, number>();
        for (const sr of s.saleReturns) {
            for (const ri of sr.items) {
                retMap.set(ri.saleItemId, (retMap.get(ri.saleItemId) || 0) + ri.quantity);
            }
        }
        // Adjust items and filter out fully returned
        const adjustedItems = s.items
            .map(i => {
                const returned = retMap.get(i.id) || 0;
                const remaining = roundQty(i.quantity - returned);
                return {
                    productName: i.product.name,
                    productCode: i.product.code,
                    warehouse: i.warehouse.name,
                    quantity: remaining,
                    unitPrice: Number(i.unitPrice),
                    totalPrice: Math.round(remaining * Number(i.unitPrice) * 100) / 100,
                };
            })
            .filter(i => i.quantity > 0);

        return {
            id: s.id,
            saleNumber: s.saleNumber,
            customer: s.customer?.name || 'ลูกค้าทั่วไป',
            totalAmount: Number(s.totalAmount),
            vatRate: Number(s.vatRate || 0),
            vatAmount: Number(s.vatAmount || 0),
            paymentMethod: s.paymentMethod,
            createdAt: s.createdAt.toISOString(),
            items: adjustedItems,
        };
    });
}

export async function getTopProducts(dateFrom?: string, dateTo?: string) {
    if (!(await isServerAdmin())) {
        throw new Error('ไม่มีสิทธิ์เข้าถึงข้อมูล');
    }
    const dateRange = getDateRange(dateFrom, dateTo);
    const saleWhere = {
        status: 'APPROVED' as const,
        deletedAt: null,
        ...(dateRange ? { createdAt: dateRange } : {}),
    };

    // Get all sale items with their return data
    const allSaleItems = await prisma.saleItem.findMany({
        where: { sale: saleWhere },
        select: {
            id: true,
            saleId: true,
            productId: true,
            quantity: true,
            totalPrice: true,
            unitPrice: true,
            product: {
                select: {
                    id: true, name: true, code: true,
                    productGroup: { select: { name: true } },
                },
            },
            sale: {
                select: {
                    saleReturns: {
                        select: { items: { select: { saleItemId: true, quantity: true } } },
                    },
                },
            },
        },
    });

    // Build global return map
    const retMap = new Map<string, number>();
    for (const si of allSaleItems) {
        for (const sr of si.sale.saleReturns) {
            for (const ri of sr.items) {
                if (!retMap.has(ri.saleItemId)) retMap.set(ri.saleItemId, 0);
                retMap.set(ri.saleItemId, retMap.get(ri.saleItemId)! + ri.quantity);
            }
        }
    }

    // Aggregate by product with returns deducted
    const productAgg = new Map<string, {
        productId: string; name: string; code: string; group: string;
        quantity: number; totalAmount: number; orderIds: Set<string>;
    }>();
    const categoryMap = new Map<string, { total: number; count: number }>();
    const productIdsWithSales = new Set<string>();

    for (const si of allSaleItems) {
        const returned = retMap.get(si.id) || 0;
        const remaining = roundQty(si.quantity - returned);
        if (remaining <= 0) continue;

        productIdsWithSales.add(si.productId);
        const adjustedTotal = Math.round(remaining * Number(si.unitPrice) * 100) / 100;

        if (!productAgg.has(si.productId)) {
            productAgg.set(si.productId, {
                productId: si.productId,
                name: si.product.name,
                code: si.product.code,
                group: si.product.productGroup?.name || '-',
                quantity: 0, totalAmount: 0, orderIds: new Set(),
            });
        }
        const p = productAgg.get(si.productId)!;
        p.quantity = roundQty(p.quantity + remaining);
        p.totalAmount = Math.round((p.totalAmount + adjustedTotal) * 100) / 100;
        p.orderIds.add(si.saleId);

        // Category aggregation
        const cat = si.product.productGroup?.name || 'ไม่มีหมวดหมู่';
        const existing = categoryMap.get(cat) || { total: 0, count: 0 };
        existing.total = Math.round((existing.total + adjustedTotal) * 100) / 100;
        existing.count = roundQty(existing.count + remaining);
        categoryMap.set(cat, existing);
    }

    const topProducts = Array.from(productAgg.values())
        .sort((a, b) => b.totalAmount - a.totalAmount)
        .map(p => ({
            productId: p.productId,
            name: p.name,
            code: p.code,
            group: p.group,
            quantity: p.quantity,
            totalAmount: p.totalAmount,
            orderCount: p.orderIds.size,
        }));

    const allProducts = await prisma.product.findMany({
        where: { deletedAt: null, isActive: true },
        select: { id: true, name: true, code: true },
    });

    const slowMovers = allProducts
        .filter(p => !productIdsWithSales.has(p.id))
        .slice(0, 10);

    const byCategory = Array.from(categoryMap.entries())
        .map(([category, data]) => ({ category, totalAmount: data.total, quantity: data.count }))
        .sort((a, b) => b.totalAmount - a.totalAmount);

    return {
        topProducts,
        slowMovers,
        byCategory,
    };
}

export async function getCustomerReport(dateFrom?: string, dateTo?: string) {
    if (!(await isServerAdmin())) {
        throw new Error('ไม่มีสิทธิ์เข้าถึงข้อมูล');
    }
    const dateRange = getDateRange(dateFrom, dateTo);
    const saleWhere = {
        status: 'APPROVED' as const,
        deletedAt: null,
        ...(dateRange ? { createdAt: dateRange } : {}),
    };

    const customers = await prisma.customer.findMany({
        where: { deletedAt: null },
        select: {
            id: true,
            name: true,
            phone: true,
            totalPoints: true,
            customerGroup: { select: { name: true } },
            sales: {
                where: saleWhere,
                select: {
                    id: true,
                    saleNumber: true,
                    totalAmount: true,
                    createdAt: true,
                    items: {
                        select: {
                            id: true,
                            quantity: true,
                            unitPrice: true,
                            totalPrice: true,
                            product: { select: { name: true, code: true, unit: true } },
                            warehouse: { select: { name: true } },
                        },
                    },
                    saleReturns: {
                        select: {
                            totalAmount: true,
                            items: { select: { saleItemId: true, quantity: true } },
                        },
                    },
                },
                orderBy: { createdAt: 'desc' },
            },
        },
        orderBy: { name: 'asc' },
    });

    return customers
        .map(c => {
            const processedSales = c.sales.map(s => {
                const retMap = new Map<string, number>();
                for (const sr of s.saleReturns || []) {
                    for (const ri of sr.items || []) {
                        retMap.set(ri.saleItemId, (retMap.get(ri.saleItemId) || 0) + ri.quantity);
                    }
                }
                const items = s.items
                    .map(it => {
                        const returned = retMap.get(it.id) || 0;
                        const remaining = Math.max(0, roundQty(it.quantity - returned));
                        const unitPrice = Number(it.unitPrice);
                        return {
                            id: it.id,
                            saleNumber: s.saleNumber,
                            createdAt: s.createdAt.toISOString(),
                            productName: it.product.name,
                            productCode: it.product.code,
                            unit: it.product.unit || '',
                            warehouse: it.warehouse.name,
                            quantity: remaining,
                            unitPrice,
                            totalPrice: Math.round(remaining * unitPrice * 100) / 100,
                        };
                    })
                    .filter(it => it.quantity > 0);

                const totalReturn = (s.saleReturns || []).reduce((sum, sr) => sum + Number(sr.totalAmount || 0), 0);
                const adjustedSaleTotal = Math.max(0, Number(s.totalAmount) - totalReturn);

                return {
                    id: s.id,
                    saleNumber: s.saleNumber,
                    createdAt: s.createdAt.toISOString(),
                    totalAmount: adjustedSaleTotal,
                    items,
                };
            }).filter(s => s.items.length > 0 || s.totalAmount > 0);

            const allItems = processedSales.flatMap(s => s.items);
            const totalAmount = processedSales.reduce((sum, s) => sum + s.totalAmount, 0);

            return {
                id: c.id,
                name: c.name,
                phone: c.phone,
                group: c.customerGroup?.name || '-',
                totalPoints: c.totalPoints,
                orderCount: processedSales.length,
                totalAmount,
                avgAmount: processedSales.length > 0 ? totalAmount / processedSales.length : 0,
                items: allItems,
            };
        })
        .filter(c => c.orderCount > 0 || c.totalAmount > 0)
        .sort((a, b) => b.totalAmount - a.totalAmount);
}
