'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { generateNumber } from '@/lib/generateNumber';
import { getServerUser } from '@/lib/server-auth';
import { roundQty } from '@/lib/utils';
import {
    getCancelledGrNumbers,
    buildActiveReceiveTxWhere,
    computeWeightedAvgCost,
    pickLatestReceiveCost,
} from '@/lib/stock-cost-queries';

async function requireAuthenticatedUser() {
    const user = await getServerUser();
    if (!user) throw new Error('กรุณาเข้าสู่ระบบใหม่');
    const dbUser = await prisma.user.findFirst({
        where: { id: user.userId, deletedAt: null },
        select: { id: true, name: true, role: true },
    });
    if (!dbUser) throw new Error('ไม่พบผู้ใช้งาน กรุณาเข้าสู่ระบบใหม่');
    return dbUser;
}

async function requireAdminUser() {
    const user = await getServerUser();
    if (!user) throw new Error('กรุณาเข้าสู่ระบบใหม่');
    if (user.role !== 'ADMIN') {
        throw new Error('ไม่มีสิทธิ์ทำรายการ (เฉพาะผู้ดูแลระบบ ADMIN เท่านั้น)');
    }
    const dbAdmin = await prisma.user.findFirst({
        where: { id: user.userId, deletedAt: null, role: 'ADMIN' },
        select: { id: true, name: true },
    });
    if (!dbAdmin) {
        throw new Error('ไม่มีสิทธิ์ทำรายการ (เฉพาะผู้ดูแลระบบ ADMIN เท่านั้น)');
    }
    return dbAdmin;
}

export async function createBranchTransfer(data: {
    branchName: string;
    warehouseId: string;
    notes?: string;
    items: {
        productId: string;
        quantity: number;
        unitCost?: number;
        lotNo?: string;
        notes?: string;
    }[];
}) {
    const dbUser = await requireAuthenticatedUser();
    const cleanBranchName = data.branchName?.trim();
    if (!cleanBranchName) {
        throw new Error('กรุณาระบุชื่อสาขาปลายทาง');
    }
    if (!data.warehouseId) {
        throw new Error('กรุณาเลือกคลังสินค้าต้นทาง');
    }
    if (!data.items || data.items.length === 0) {
        throw new Error('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');
    }
    if (data.items.some(i => !i.productId || roundQty(i.quantity) <= 0)) {
        throw new Error('กรุณาเลือกสินค้าและระบุจำนวนที่มากกว่า 0 ให้ครบทุกรายการ');
    }

    const warehouse = await prisma.warehouse.findFirst({
        where: { id: data.warehouseId, deletedAt: null },
        select: { id: true, name: true },
    });
    if (!warehouse) {
        throw new Error('ไม่พบคลังสินค้าต้นทาง');
    }

    // Aggregate requested qty per product to validate stock accurately
    const requestedByProduct = new Map<string, number>();
    for (const item of data.items) {
        const prev = requestedByProduct.get(item.productId) || 0;
        requestedByProduct.set(item.productId, roundQty(prev + roundQty(item.quantity)));
    }
    const uniqueProductIds = Array.from(requestedByProduct.keys());

    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        const transferNumber = await generateNumber('BT');
        try {
            const created = await prisma.$transaction(async (tx) => {
                const [products, stocks] = await Promise.all([
                    tx.product.findMany({
                        where: { id: { in: uniqueProductIds }, deletedAt: null },
                        select: { id: true, code: true, name: true, unit: true, cost: true },
                    }),
                    tx.productStock.findMany({
                        where: {
                            warehouseId: data.warehouseId,
                            productId: { in: uniqueProductIds },
                        },
                    }),
                ]);

                const productMap = new Map(products.map(p => [p.id, p]));
                const stockMap = new Map(stocks.map(s => [s.productId, s]));

                // Validate stock availability in source warehouse
                const insufficient: string[] = [];
                for (const [pid, reqQty] of requestedByProduct.entries()) {
                    const prod = productMap.get(pid);
                    if (!prod) {
                        throw new Error('ไม่พบข้อมูลสินค้าบางรายการ กรุณารีเฟรชหน้าจอ');
                    }
                    const avail = roundQty(stockMap.get(pid)?.quantity ?? 0);
                    if (avail < reqQty) {
                        insufficient.push(`${prod.code} ${prod.name} (คงเหลือ ${avail} ${prod.unit}, ต้องการโอน ${reqQty} ${prod.unit})`);
                    }
                }
                if (insufficient.length > 0) {
                    throw new Error(`สต็อกในคลัง "${warehouse.name}" ไม่เพียงพอ:\n• ${insufficient.join('\n• ')}`);
                }

                // Resolve unitCost and totalCost per line
                const resolvedItems = data.items.map(item => {
                    const prod = productMap.get(item.productId)!;
                    const st = stockMap.get(item.productId);
                    const defaultCost = Number(prod.cost) > 0 ? Number(prod.cost) : Number(st?.avgCost || 0);
                    const useCustomCost =
                        dbUser.role === 'ADMIN' &&
                        typeof item.unitCost === 'number' &&
                        !isNaN(item.unitCost) &&
                        item.unitCost >= 0;
                    const unitCost = Math.round((useCustomCost ? item.unitCost! : defaultCost) * 100) / 100;
                    const qty = roundQty(item.quantity);
                    const totalCost = Math.round(qty * unitCost * 100) / 100;
                    return {
                        productId: item.productId,
                        warehouseId: data.warehouseId,
                        quantity: qty,
                        unitCost,
                        totalCost,
                        lotNo: item.lotNo?.trim() || null,
                        notes: item.notes?.trim() || null,
                    };
                });

                const totalAmount = Math.round(
                    resolvedItems.reduce((sum, it) => sum + it.totalCost, 0) * 100
                ) / 100;

                const bt = await tx.branchTransfer.create({
                    data: {
                        transferNumber,
                        direction: 'OUT',
                        branchName: cleanBranchName,
                        warehouseId: data.warehouseId,
                        status: 'APPROVED',
                        totalAmount,
                        notes: data.notes?.trim() || null,
                        createdById: dbUser.id,
                        items: {
                            create: resolvedItems,
                        },
                    },
                });

                // Deduct stock per product and write StockTransaction logs
                const runningDeduction = new Map<string, number>();
                for (const item of resolvedItems) {
                    const prevDed = runningDeduction.get(item.productId) || 0;
                    runningDeduction.set(item.productId, roundQty(prevDed + item.quantity));
                }

                for (const [pid, totalDeductQty] of runningDeduction.entries()) {
                    const curStock = stockMap.get(pid);
                    const curQty = roundQty(curStock?.quantity ?? 0);
                    const prod = productMap.get(pid)!;
                    const fallbackAvg = Number(prod.cost) || 0;

                    await tx.productStock.upsert({
                        where: {
                            productId_warehouseId: {
                                productId: pid,
                                warehouseId: data.warehouseId,
                            },
                        },
                        update: {
                            quantity: roundQty(curQty - totalDeductQty),
                        },
                        create: {
                            productId: pid,
                            warehouseId: data.warehouseId,
                            quantity: -totalDeductQty,
                            avgCost: fallbackAvg,
                            lastCost: fallbackAvg,
                        },
                    });
                }

                for (const item of resolvedItems) {
                    await tx.stockTransaction.create({
                        data: {
                            productId: item.productId,
                            warehouseId: data.warehouseId,
                            type: 'BRANCH_TRANSFER_OUT',
                            quantity: -item.quantity,
                            unitCost: item.unitCost,
                            reference: transferNumber,
                            lotNo: item.lotNo,
                            userId: dbUser.id,
                            notes: `โอนไปสาขา ${cleanBranchName} (${transferNumber})${item.notes ? ` - ${item.notes}` : ''}`,
                        },
                    });
                }

                return bt;
            });

            revalidatePath('/transfers');
            revalidatePath('/products');
            revalidatePath('/reports');
            return { id: created.id, transferNumber: created.transferNumber };
        } catch (err: unknown) {
            lastError = err as Error;
            const code = (err as { code?: string })?.code;
            if (code === 'P2002') {
                continue;
            }
            throw err;
        }
    }

    throw lastError || new Error('ไม่สามารถสร้างเลขที่ใบโอนสาขาได้');
}

export async function cancelBranchTransfer(id: string, reason: string) {
    const dbAdmin = await requireAdminUser();
    const cleanReason = reason?.trim();
    if (!cleanReason) {
        throw new Error('กรุณาระบุเหตุผลการยกเลิกเอกสารโอนสาขา');
    }

    const bt = await prisma.branchTransfer.findFirst({
        where: { id, deletedAt: null },
        include: { items: true, warehouse: { select: { name: true } } },
    });
    if (!bt) {
        throw new Error('ไม่พบเอกสารโอนสาขา');
    }
    if (bt.status === 'CANCELLED') {
        throw new Error('เอกสารนี้ถูกยกเลิกไปแล้ว');
    }

    await prisma.$transaction(async (tx) => {
        // Group quantities by productId + warehouseId
        const grouped = new Map<string, { productId: string; warehouseId: string; qty: number }>();
        for (const item of bt.items) {
            const key = `${item.productId}_${item.warehouseId}`;
            const cur = grouped.get(key);
            if (cur) {
                cur.qty = roundQty(cur.qty + roundQty(item.quantity));
            } else {
                grouped.set(key, {
                    productId: item.productId,
                    warehouseId: item.warehouseId,
                    qty: roundQty(item.quantity),
                });
            }
        }

        for (const entry of grouped.values()) {
            const curStock = await tx.productStock.findUnique({
                where: {
                    productId_warehouseId: {
                        productId: entry.productId,
                        warehouseId: entry.warehouseId,
                    },
                },
            });
            const curQty = roundQty(curStock?.quantity ?? 0);
            // OUT cancelled => add stock back (+qty). IN cancelled => deduct stock back (-qty).
            const nextQty = bt.direction === 'OUT'
                ? roundQty(curQty + entry.qty)
                : roundQty(curQty - entry.qty);

            await tx.productStock.upsert({
                where: {
                    productId_warehouseId: {
                        productId: entry.productId,
                        warehouseId: entry.warehouseId,
                    },
                },
                update: { quantity: nextQty },
                create: {
                    productId: entry.productId,
                    warehouseId: entry.warehouseId,
                    quantity: nextQty,
                },
            });
        }

        for (const item of bt.items) {
            const signedQty = bt.direction === 'OUT' ? roundQty(item.quantity) : -roundQty(item.quantity);
            const actionText = bt.direction === 'OUT'
                ? `ยกเลิกโอนไปสาขา ${bt.branchName}`
                : `ยกเลิกรับโอนจากสาขา ${bt.branchName}`;

            await tx.stockTransaction.create({
                data: {
                    productId: item.productId,
                    warehouseId: item.warehouseId,
                    type: 'BRANCH_TRANSFER_CANCEL',
                    quantity: signedQty,
                    unitCost: item.unitCost,
                    reference: bt.transferNumber,
                    lotNo: item.lotNo,
                    userId: dbAdmin.id,
                    notes: `${actionText} (${bt.transferNumber}) — เหตุผล: ${cleanReason}`,
                },
            });
        }

        await tx.branchTransfer.update({
            where: { id },
            data: {
                status: 'CANCELLED',
                cancelledAt: new Date(),
                cancelledById: dbAdmin.id,
                cancelReason: cleanReason,
            },
        });

        // If an incoming transfer (IN) was cancelled, refresh AVG/LAST product costs for affected products
        if (bt.direction === 'IN') {
            const affectedProductIds = Array.from(new Set(bt.items.map(i => i.productId)));
            const cancelledRefs = await getCancelledGrNumbers(tx, affectedProductIds);
            const affectedProducts = await tx.product.findMany({
                where: { id: { in: affectedProductIds } },
                select: { id: true, cost: true, costMethod: true },
            });

            for (const prod of affectedProducts) {
                if (prod.costMethod === 'AVG') {
                    const receives = await tx.stockTransaction.findMany({
                        where: buildActiveReceiveTxWhere({ productId: prod.id, cancelledRefs }),
                        select: { quantity: true, unitCost: true },
                    });
                    if (receives.length > 0) {
                        const nextCost = computeWeightedAvgCost(receives);
                        await tx.product.update({ where: { id: prod.id }, data: { cost: nextCost } });
                    }
                } else if (prod.costMethod === 'LAST') {
                    const recent = await tx.stockTransaction.findMany({
                        where: buildActiveReceiveTxWhere({ productId: prod.id, cancelledRefs }),
                        orderBy: { createdAt: 'desc' },
                        take: 10,
                        select: { unitCost: true, reference: true },
                    });
                    if (recent.length > 0) {
                        const nextCost = pickLatestReceiveCost(recent);
                        await tx.product.update({ where: { id: prod.id }, data: { cost: nextCost } });
                    }
                }
            }
        }
    });

    revalidatePath('/transfers');
    revalidatePath(`/transfers/branch/${id}`);
    revalidatePath('/products');
    revalidatePath('/reports');
}
