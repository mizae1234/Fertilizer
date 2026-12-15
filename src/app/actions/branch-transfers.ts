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
                        status: 'PENDING',
                        totalAmount,
                        notes: data.notes?.trim() || null,
                        createdById: dbUser.id,
                        items: {
                            create: resolvedItems,
                        },
                    },
                });

                return bt;
            });

            revalidatePath('/transfers');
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

export async function updateOutgoingBranchTransfer(
    id: string,
    data: {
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
    }
) {
    const dbUser = await requireAuthenticatedUser();
    const existing = await prisma.branchTransfer.findFirst({
        where: { id, deletedAt: null },
        include: { items: true },
    });
    if (!existing || existing.direction !== 'OUT' || existing.status !== 'PENDING') {
        throw new Error('สามารถแก้ไขได้เฉพาะเอกสารโอนออกที่อยู่ในสถานะรออนุมัติเท่านั้น');
    }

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

    const requestedByProduct = new Map<string, number>();
    for (const item of data.items) {
        const prev = requestedByProduct.get(item.productId) || 0;
        requestedByProduct.set(item.productId, roundQty(prev + roundQty(item.quantity)));
    }
    const uniqueProductIds = Array.from(requestedByProduct.keys());

    const [products, stocks] = await Promise.all([
        prisma.product.findMany({
            where: { id: { in: uniqueProductIds }, deletedAt: null },
            select: { id: true, code: true, name: true, unit: true, cost: true },
        }),
        prisma.productStock.findMany({
            where: {
                warehouseId: data.warehouseId,
                productId: { in: uniqueProductIds },
            },
        }),
    ]);

    const productMap = new Map(products.map(p => [p.id, p]));
    const stockMap = new Map(stocks.map(s => [s.productId, s]));

    const insufficient: string[] = [];
    for (const [pid, reqQty] of requestedByProduct.entries()) {
        const prod = productMap.get(pid);
        if (!prod) {
            throw new Error('ไม่พบข้อมูลสินค้าบางรายการ กรุณารีเฟรชหน้าจอ');
        }
        const avail = roundQty(stockMap.get(pid)?.quantity ?? 0);
        if (avail < reqQty) {
            insufficient.push(
                `${prod.code} ${prod.name} (คงเหลือ ${avail} ${prod.unit}, ต้องการโอน ${reqQty} ${prod.unit})`
            );
        }
    }
    if (insufficient.length > 0) {
        throw new Error(`สต็อกในคลัง "${warehouse.name}" ไม่เพียงพอ:\n• ${insufficient.join('\n• ')}`);
    }

    const prevItems = existing.items;
    const resolvedItems = data.items.map(item => {
        const prod = productMap.get(item.productId)!;
        const st = stockMap.get(item.productId);
        const prevLine = prevItems.find(p => p.productId === item.productId);
        const defaultCost =
            Number(prod.cost) > 0 ? Number(prod.cost) : Number(st?.avgCost || 0);
        const fallbackCost = prevLine ? Number(prevLine.unitCost) : defaultCost;
        const useCustomCost =
            dbUser.role === 'ADMIN' &&
            typeof item.unitCost === 'number' &&
            !isNaN(item.unitCost) &&
            item.unitCost >= 0;
        const unitCost = Math.round((useCustomCost ? item.unitCost! : fallbackCost) * 100) / 100;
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

    const totalAmount =
        Math.round(resolvedItems.reduce((sum, it) => sum + it.totalCost, 0) * 100) / 100;

    await prisma.$transaction(async (tx) => {
        await tx.branchTransferItem.deleteMany({ where: { branchTransferId: id } });
        await tx.branchTransfer.update({
            where: { id },
            data: {
                branchName: cleanBranchName,
                warehouseId: data.warehouseId,
                notes: data.notes?.trim() || null,
                totalAmount,
                items: {
                    create: resolvedItems,
                },
            },
        });
    });

    revalidatePath('/transfers');
    revalidatePath(`/transfers/branch/${id}`);
}

export async function approveOutgoingBranchTransfer(id: string) {
    const dbAdmin = await requireAdminUser();
    const bt = await prisma.branchTransfer.findFirst({
        where: { id, deletedAt: null },
        include: {
            items: true,
            warehouse: { select: { id: true, name: true } },
        },
    });
    if (!bt || bt.direction !== 'OUT' || bt.status !== 'PENDING') {
        throw new Error('ไม่สามารถอนุมัติเอกสารนี้ได้ (ต้องเป็นเอกสารโอนออกสถานะรออนุมัติ)');
    }

    await prisma.$transaction(
        async (tx) => {
            // Aggregate required deduction per (productId, warehouseId)
            const requestedByProdWh = new Map<
                string,
                { productId: string; warehouseId: string; qty: number }
            >();
            for (const item of bt.items) {
                const whId = item.warehouseId || bt.warehouseId;
                const key = `${item.productId}_${whId}`;
                const prev = requestedByProdWh.get(key);
                if (prev) {
                    prev.qty = roundQty(prev.qty + roundQty(item.quantity));
                } else {
                    requestedByProdWh.set(key, {
                        productId: item.productId,
                        warehouseId: whId,
                        qty: roundQty(item.quantity),
                    });
                }
            }

            const uniqueProductIds = Array.from(new Set(bt.items.map(i => i.productId)));
            const uniqueWarehouseIds = Array.from(
                new Set(bt.items.map(i => i.warehouseId || bt.warehouseId))
            );

            const [products, stocks, warehouses] = await Promise.all([
                tx.product.findMany({
                    where: { id: { in: uniqueProductIds }, deletedAt: null },
                    select: { id: true, code: true, name: true, unit: true, cost: true },
                }),
                tx.productStock.findMany({
                    where: {
                        productId: { in: uniqueProductIds },
                        warehouseId: { in: uniqueWarehouseIds },
                    },
                }),
                tx.warehouse.findMany({
                    where: { id: { in: uniqueWarehouseIds } },
                    select: { id: true, name: true },
                }),
            ]);

            const productMap = new Map(products.map(p => [p.id, p]));
            const warehouseMap = new Map(warehouses.map(w => [w.id, w.name]));
            const stockMap = new Map(
                stocks.map(s => [`${s.productId}_${s.warehouseId}`, s])
            );

            // Re-validate real-time stock availability at moment of approval
            const insufficient: string[] = [];
            for (const entry of requestedByProdWh.values()) {
                const prod = productMap.get(entry.productId);
                if (!prod) {
                    throw new Error('ไม่พบข้อมูลสินค้าบางรายการ กรุณาตรวจสอบรายการสินค้า');
                }
                const curStock = stockMap.get(`${entry.productId}_${entry.warehouseId}`);
                const avail = roundQty(curStock?.quantity ?? 0);
                if (avail < entry.qty) {
                    const whName = warehouseMap.get(entry.warehouseId) || bt.warehouse.name;
                    insufficient.push(
                        `${prod.code} ${prod.name} [${whName}] (คงเหลือ ${avail} ${prod.unit}, ต้องการโอน ${entry.qty} ${prod.unit})`
                    );
                }
            }
            if (insufficient.length > 0) {
                throw new Error(
                    `สต็อกคงเหลือไม่เพียงพอสำหรับการอนุมัติโอนออก:\n• ${insufficient.join('\n• ')}`
                );
            }

            // Atomically claim PENDING -> APPROVED
            const claimed = await tx.branchTransfer.updateMany({
                where: { id, direction: 'OUT', status: 'PENDING', deletedAt: null },
                data: { status: 'APPROVED' },
            });
            if (claimed.count === 0) {
                throw new Error('สถานะเอกสารเปลี่ยนแปลงแล้ว กรุณารีเฟรชหน้าจอ');
            }

            // Deduct stock per (productId, warehouseId)
            for (const entry of requestedByProdWh.values()) {
                const curStock = stockMap.get(`${entry.productId}_${entry.warehouseId}`);
                const curQty = roundQty(curStock?.quantity ?? 0);
                const prod = productMap.get(entry.productId)!;
                const fallbackAvg = Number(prod.cost) || 0;

                await tx.productStock.upsert({
                    where: {
                        productId_warehouseId: {
                            productId: entry.productId,
                            warehouseId: entry.warehouseId,
                        },
                    },
                    update: {
                        quantity: roundQty(curQty - entry.qty),
                    },
                    create: {
                        productId: entry.productId,
                        warehouseId: entry.warehouseId,
                        quantity: -entry.qty,
                        avgCost: fallbackAvg,
                        lastCost: fallbackAvg,
                    },
                });
            }

            // Write BRANCH_TRANSFER_OUT StockTransaction logs
            for (const item of bt.items) {
                const whId = item.warehouseId || bt.warehouseId;
                const qty = roundQty(item.quantity);
                await tx.stockTransaction.create({
                    data: {
                        productId: item.productId,
                        warehouseId: whId,
                        type: 'BRANCH_TRANSFER_OUT',
                        quantity: -qty,
                        unitCost: Number(item.unitCost),
                        reference: bt.transferNumber,
                        lotNo: item.lotNo,
                        userId: dbAdmin.id,
                        notes: `โอนไปสาขา ${bt.branchName} (${bt.transferNumber})${item.notes ? ` - ${item.notes}` : ''}`,
                    },
                });
            }
        },
        { timeout: 30000 }
    );

    revalidatePath('/transfers');
    revalidatePath(`/transfers/branch/${id}`);
    revalidatePath('/products');
    revalidatePath('/reports');
}

// ============ Incoming Branch Transfer (คีย์รับโอนจากสาขาอื่น รอ ADMIN อนุมัติเหมือน GR) ============

export async function createIncomingBranchTransfer(data: {
    branchName: string;
    sourceTransferNo?: string;
    warehouseId: string;
    notes?: string;
    items: {
        productId: string;
        warehouseId?: string;
        quantity: number;
        unitCost?: number;
        lotNo?: string;
        notes?: string;
    }[];
}) {
    const dbUser = await requireAuthenticatedUser();
    const cleanBranchName = data.branchName?.trim();
    const cleanSourceNo = data.sourceTransferNo?.trim() || null;

    if (!cleanBranchName) {
        throw new Error('กรุณาระบุชื่อสาขาต้นทางที่โอนสินค้ามา');
    }
    if (!data.warehouseId) {
        throw new Error('กรุณาเลือกคลังสินค้าหลักที่จะรับเข้า');
    }
    if (!data.items || data.items.length === 0) {
        throw new Error('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');
    }
    if (data.items.some(i => !i.productId || roundQty(i.quantity) <= 0)) {
        throw new Error('กรุณาเลือกสินค้าและระบุจำนวนที่มากกว่า 0 ให้ครบทุกรายการ');
    }

    if (cleanSourceNo) {
        const duplicate = await prisma.branchTransfer.findFirst({
            where: {
                direction: 'IN',
                sourceTransferNo: cleanSourceNo,
                status: { in: ['PENDING', 'APPROVED'] },
                deletedAt: null,
            },
            select: { transferNumber: true, status: true },
        });
        if (duplicate) {
            throw new Error(
                `เลขที่ใบโอนต้นทาง "${cleanSourceNo}" เคยถูกบันทึกในระบบแล้ว (${duplicate.transferNumber}) เพื่อป้องกันการรับสต็อกซ้ำ`
            );
        }
    }

    const uniqueProductIds = Array.from(new Set(data.items.map(i => i.productId)));
    const uniqueWarehouseIds = Array.from(
        new Set([data.warehouseId, ...data.items.map(i => i.warehouseId || data.warehouseId)])
    );

    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        const transferNumber = await generateNumber('BT');
        try {
            const created = await prisma.$transaction(async (tx) => {
                const [warehouses, products, stocks] = await Promise.all([
                    tx.warehouse.findMany({
                        where: { id: { in: uniqueWarehouseIds }, deletedAt: null },
                        select: { id: true },
                    }),
                    tx.product.findMany({
                        where: { id: { in: uniqueProductIds }, deletedAt: null },
                        select: { id: true, cost: true },
                    }),
                    tx.productStock.findMany({
                        where: {
                            warehouseId: { in: uniqueWarehouseIds },
                            productId: { in: uniqueProductIds },
                        },
                    }),
                ]);

                const whSet = new Set(warehouses.map(w => w.id));
                if (!whSet.has(data.warehouseId)) {
                    throw new Error('ไม่พบคลังสินค้าที่จะรับเข้า');
                }
                const productMap = new Map(products.map(p => [p.id, p]));

                const resolvedItems = data.items.map(item => {
                    const prod = productMap.get(item.productId);
                    if (!prod) {
                        throw new Error('ไม่พบข้อมูลสินค้าบางรายการ กรุณารีเฟรชหน้าจอ');
                    }
                    const targetWhId = item.warehouseId && whSet.has(item.warehouseId) ? item.warehouseId : data.warehouseId;
                    const st = stocks.find(s => s.productId === item.productId && s.warehouseId === targetWhId);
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
                        warehouseId: targetWhId,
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

                return tx.branchTransfer.create({
                    data: {
                        transferNumber,
                        direction: 'IN',
                        branchName: cleanBranchName,
                        sourceTransferNo: cleanSourceNo,
                        warehouseId: data.warehouseId,
                        status: 'PENDING',
                        totalAmount,
                        notes: data.notes?.trim() || null,
                        createdById: dbUser.id,
                        items: {
                            create: resolvedItems,
                        },
                    },
                });
            });

            revalidatePath('/transfers');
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

    throw lastError || new Error('ไม่สามารถสร้างเลขที่ใบรับโอนสาขาได้');
}

export async function updateIncomingBranchTransfer(
    id: string,
    data: {
        branchName: string;
        sourceTransferNo?: string;
        warehouseId: string;
        notes?: string;
        items: {
            productId: string;
            warehouseId?: string;
            quantity: number;
            unitCost?: number;
            lotNo?: string;
            notes?: string;
        }[];
    }
) {
    const dbUser = await requireAuthenticatedUser();
    const existing = await prisma.branchTransfer.findFirst({
        where: { id, deletedAt: null },
        include: { items: true },
    });
    if (!existing || existing.direction !== 'IN' || existing.status !== 'PENDING') {
        throw new Error('สามารถแก้ไขได้เฉพาะเอกสารรับโอนเข้าที่อยู่ในสถานะรออนุมัติเท่านั้น');
    }

    const cleanBranchName = data.branchName?.trim();
    const cleanSourceNo = data.sourceTransferNo?.trim() || null;
    if (!cleanBranchName) {
        throw new Error('กรุณาระบุชื่อสาขาต้นทาง');
    }
    if (!data.warehouseId) {
        throw new Error('กรุณาเลือกคลังสินค้าหลัก');
    }
    if (!data.items || data.items.length === 0) {
        throw new Error('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');
    }
    if (data.items.some(i => !i.productId || roundQty(i.quantity) <= 0)) {
        throw new Error('กรุณาเลือกสินค้าและระบุจำนวนที่มากกว่า 0 ให้ครบทุกรายการ');
    }

    if (cleanSourceNo) {
        const duplicate = await prisma.branchTransfer.findFirst({
            where: {
                id: { not: id },
                direction: 'IN',
                sourceTransferNo: cleanSourceNo,
                status: { in: ['PENDING', 'APPROVED'] },
                deletedAt: null,
            },
            select: { transferNumber: true },
        });
        if (duplicate) {
            throw new Error(
                `เลขที่ใบโอนต้นทาง "${cleanSourceNo}" ซ้ำกับเอกสาร ${duplicate.transferNumber}`
            );
        }
    }

    const uniqueProductIds = Array.from(new Set(data.items.map(i => i.productId)));
    const [products, prevItems] = await Promise.all([
        prisma.product.findMany({
            where: { id: { in: uniqueProductIds }, deletedAt: null },
            select: { id: true, cost: true },
        }),
        Promise.resolve(existing.items),
    ]);
    const productMap = new Map(products.map(p => [p.id, p]));

    const resolvedItems = data.items.map(item => {
        const prod = productMap.get(item.productId);
        if (!prod) {
            throw new Error('ไม่พบข้อมูลสินค้าบางรายการ กรุณารีเฟรชหน้าจอ');
        }
        const prevLine = prevItems.find(p => p.productId === item.productId);
        const fallbackCost = prevLine ? Number(prevLine.unitCost) : Number(prod.cost) || 0;
        const useCustomCost =
            dbUser.role === 'ADMIN' &&
            typeof item.unitCost === 'number' &&
            !isNaN(item.unitCost) &&
            item.unitCost >= 0;
        const unitCost = Math.round((useCustomCost ? item.unitCost! : fallbackCost) * 100) / 100;
        const qty = roundQty(item.quantity);
        const totalCost = Math.round(qty * unitCost * 100) / 100;

        return {
            productId: item.productId,
            warehouseId: item.warehouseId || data.warehouseId,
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

    await prisma.$transaction(async (tx) => {
        await tx.branchTransferItem.deleteMany({ where: { branchTransferId: id } });
        await tx.branchTransfer.update({
            where: { id },
            data: {
                branchName: cleanBranchName,
                sourceTransferNo: cleanSourceNo,
                warehouseId: data.warehouseId,
                notes: data.notes?.trim() || null,
                totalAmount,
                items: {
                    create: resolvedItems,
                },
            },
        });
    });

    revalidatePath('/transfers');
    revalidatePath(`/transfers/branch/${id}`);
}

export async function approveIncomingBranchTransfer(
    id: string,
    costMethodOverrides?: Record<string, string>
) {
    const dbAdmin = await requireAdminUser();
    const bt = await prisma.branchTransfer.findFirst({
        where: { id, deletedAt: null },
        include: { items: true },
    });
    if (!bt || bt.direction !== 'IN' || bt.status !== 'PENDING') {
        throw new Error('ไม่สามารถอนุมัติเอกสารนี้ได้ (ต้องเป็นเอกสารรับโอนเข้าสถานะรออนุมัติ)');
    }

    await prisma.$transaction(
        async (tx) => {
            const claimed = await tx.branchTransfer.updateMany({
                where: { id, direction: 'IN', status: 'PENDING', deletedAt: null },
                data: { status: 'APPROVED' },
            });
            if (claimed.count === 0) {
                throw new Error('สถานะเอกสารเปลี่ยนแปลงแล้ว กรุณารีเฟรชหน้าจอ');
            }

            // Persist costMethod changes on Product (excluding one-time 'KEEP' option)
            if (costMethodOverrides) {
                for (const [productId, method] of Object.entries(costMethodOverrides)) {
                    if (method === 'AVG' || method === 'LAST' || method === 'MANUAL') {
                        await tx.product.update({
                            where: { id: productId },
                            data: { costMethod: method },
                        });
                    }
                }
            }

            const productIds = Array.from(new Set(bt.items.map(i => i.productId)));
            const products = await tx.product.findMany({
                where: { id: { in: productIds } },
                select: { id: true, name: true, cost: true, costMethod: true },
            });
            const productMap = new Map(products.map(p => [p.id, p]));

            // 1) Group stock increments by (productId, warehouseId) so multi-line items blend atomically per warehouse
            const whGroups = new Map<
                string,
                { productId: string; warehouseId: string; addQty: number; addValue: number }
            >();
            for (const item of bt.items) {
                const targetWhId = item.warehouseId || bt.warehouseId;
                const itemQty = roundQty(item.quantity);
                const lineUnitCost = Math.round(Number(item.unitCost) * 100) / 100;
                const key = `${item.productId}_${targetWhId}`;
                const group = whGroups.get(key);
                if (group) {
                    group.addQty = roundQty(group.addQty + itemQty);
                    group.addValue += itemQty * lineUnitCost;
                } else {
                    whGroups.set(key, {
                        productId: item.productId,
                        warehouseId: targetWhId,
                        addQty: itemQty,
                        addValue: itemQty * lineUnitCost,
                    });
                }
            }

            for (const group of whGroups.values()) {
                const existingStock = await tx.productStock.findUnique({
                    where: {
                        productId_warehouseId: {
                            productId: group.productId,
                            warehouseId: group.warehouseId,
                        },
                    },
                });

                const groupBlendedCost = group.addQty > 0 ? group.addValue / group.addQty : 0;
                const roundedGroupBlendedCost = Math.round(groupBlendedCost * 100) / 100;

                if (existingStock) {
                    const oldQty = existingStock.quantity;
                    const oldCost = Number(existingStock.avgCost);
                    const totalQty = roundQty(oldQty + group.addQty);
                    const avgCost =
                        oldQty <= 0
                            ? groupBlendedCost
                            : totalQty > 0
                              ? (oldQty * oldCost + group.addValue) / totalQty
                              : groupBlendedCost;

                    await tx.productStock.update({
                        where: { id: existingStock.id },
                        data: {
                            quantity: totalQty,
                            avgCost: parseFloat(avgCost.toFixed(2)),
                            lastCost:
                                roundedGroupBlendedCost > 0 || Number(existingStock.lastCost) === 0
                                    ? roundedGroupBlendedCost
                                    : existingStock.lastCost,
                        },
                    });
                } else {
                    await tx.productStock.create({
                        data: {
                            productId: group.productId,
                            warehouseId: group.warehouseId,
                            quantity: group.addQty,
                            avgCost: roundedGroupBlendedCost,
                            lastCost: roundedGroupBlendedCost,
                        },
                    });
                }
            }

            for (const item of bt.items) {
                const targetWhId = item.warehouseId || bt.warehouseId;
                const newQty = roundQty(item.quantity);
                const lineUnitCost = Math.round(Number(item.unitCost) * 100) / 100;

                await tx.stockTransaction.create({
                    data: {
                        productId: item.productId,
                        warehouseId: targetWhId,
                        type: 'BRANCH_TRANSFER_IN',
                        quantity: newQty,
                        unitCost: lineUnitCost,
                        reference: bt.transferNumber,
                        lotNo: item.lotNo || null,
                        userId: dbAdmin.id,
                        notes: `รับโอนจากสาขา ${bt.branchName}${bt.sourceTransferNo ? ` [อ้างอิง ${bt.sourceTransferNo}]` : ''} (${bt.transferNumber})${item.notes ? ` - ${item.notes}` : ''}`,
                    },
                });
            }

            // 2) Update Product.cost according to costMethod (unless 'KEEP' was selected for this transfer)
            for (const productId of productIds) {
                const prod = productMap.get(productId);
                if (!prod) continue;
                const override = costMethodOverrides?.[productId];
                if (override === 'KEEP') continue;

                const itemsForProd = bt.items.filter(i => i.productId === productId);
                if (itemsForProd.length === 0) continue;

                const method = override || prod.costMethod || 'MANUAL';
                const oldCost = Number(prod.cost);
                const totalNewQty = roundQty(itemsForProd.reduce((s, i) => s + roundQty(i.quantity), 0));
                const totalNewValue = itemsForProd.reduce(
                    (s, i) => s + roundQty(i.quantity) * Number(i.unitCost),
                    0
                );
                const blendedNewCost = totalNewQty > 0 ? totalNewValue / totalNewQty : 0;
                const repCost = Math.round(blendedNewCost * 100) / 100;

                if (method === 'AVG') {
                    const stockAgg = await tx.productStock.aggregate({
                        where: { productId, warehouse: { deletedAt: null } },
                        _sum: { quantity: true },
                    });
                    const stockBefore = roundQty((stockAgg._sum.quantity ?? 0) - totalNewQty);
                    let newAvg =
                        stockBefore <= 0
                            ? blendedNewCost
                            : (stockBefore * oldCost + totalNewValue) / (stockBefore + totalNewQty);
                    newAvg = Math.round(newAvg * 100) / 100;

                    if (newAvg !== oldCost) {
                        await tx.product.update({
                            where: { id: productId },
                            data: { cost: newAvg },
                        });
                        await tx.productLog.create({
                            data: {
                                productId,
                                userId: dbAdmin.id,
                                action: 'COST_UPDATE',
                                field: 'cost',
                                oldValue: String(oldCost),
                                newValue: String(newAvg),
                                details: `อัปเดตต้นทุนเฉลี่ยจากรับโอนสาขา ${bt.branchName} จาก ฿${oldCost} → ฿${newAvg} (${bt.transferNumber})`,
                            },
                        });
                    }
                } else if (method === 'LAST' || method === 'MANUAL') {
                    if (repCost !== oldCost) {
                        await tx.product.update({
                            where: { id: productId },
                            data: { cost: repCost },
                        });
                        await tx.productLog.create({
                            data: {
                                productId,
                                userId: dbAdmin.id,
                                action: 'COST_UPDATE',
                                field: 'cost',
                                oldValue: String(oldCost),
                                newValue: String(repCost),
                                details: `อัปเดตต้นทุนจากรับโอนสาขา ${bt.branchName} จาก ฿${oldCost} → ฿${repCost} (${bt.transferNumber})`,
                            },
                        });
                    }
                }
            }
        },
        { timeout: 30000 }
    );

    revalidatePath('/transfers');
    revalidatePath(`/transfers/branch/${id}`);
    revalidatePath('/products');
    revalidatePath('/reports');
}

export async function rejectBranchTransfer(id: string) {
    await requireAdminUser();
    const bt = await prisma.branchTransfer.findFirst({
        where: { id, deletedAt: null },
        select: { direction: true, status: true },
    });
    if (!bt || bt.status !== 'PENDING') {
        throw new Error('สามารถปฏิเสธได้เฉพาะเอกสารโอนสาขาที่อยู่ในสถานะรออนุมัติเท่านั้น');
    }
    const updated = await prisma.branchTransfer.updateMany({
        where: { id, status: 'PENDING', deletedAt: null },
        data: { status: 'REJECTED' },
    });
    if (updated.count === 0) {
        throw new Error('สถานะเอกสารเปลี่ยนแปลงแล้ว กรุณารีเฟรชหน้าจอ');
    }
    revalidatePath('/transfers');
    revalidatePath(`/transfers/branch/${id}`);
}

export async function rejectIncomingBranchTransfer(id: string) {
    return rejectBranchTransfer(id);
}

export async function deletePendingBranchTransfer(id: string) {
    await requireAuthenticatedUser();
    const bt = await prisma.branchTransfer.findFirst({
        where: { id, deletedAt: null },
        select: { status: true },
    });
    if (!bt) throw new Error('ไม่พบเอกสาร');
    if (bt.status === 'APPROVED' || bt.status === 'CANCELLED') {
        throw new Error('ไม่สามารถลบเอกสารที่อนุมัติหรือยกเลิกแล้วได้');
    }
    await prisma.branchTransfer.update({
        where: { id },
        data: { deletedAt: new Date() },
    });
    revalidatePath('/transfers');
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
    if (bt.status !== 'APPROVED') {
        throw new Error('สามารถยกเลิกและคืนสต็อกได้เฉพาะเอกสารที่อนุมัติแล้วเท่านั้น');
    }

    await prisma.$transaction(
        async (tx) => {
            const claimed = await tx.branchTransfer.updateMany({
                where: { id, status: 'APPROVED', deletedAt: null },
                data: {
                    status: 'CANCELLED',
                    cancelledAt: new Date(),
                    cancelledById: dbAdmin.id,
                    cancelReason: cleanReason,
                },
            });
            if (claimed.count === 0) {
                throw new Error('สถานะเอกสารเปลี่ยนแปลงแล้ว กรุณารีเฟรชหน้าจอ');
            }

            // Group quantities by productId + warehouseId
            const grouped = new Map<string, { productId: string; warehouseId: string; qty: number }>();
            for (const item of bt.items) {
                const whId = item.warehouseId || bt.warehouseId;
                const key = `${item.productId}_${whId}`;
                const cur = grouped.get(key);
                if (cur) {
                    cur.qty = roundQty(cur.qty + roundQty(item.quantity));
                } else {
                    grouped.set(key, {
                        productId: item.productId,
                        warehouseId: whId,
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
                const nextQty =
                    bt.direction === 'OUT'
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
                const whId = item.warehouseId || bt.warehouseId;
                const signedQty =
                    bt.direction === 'OUT' ? roundQty(item.quantity) : -roundQty(item.quantity);
                const actionText =
                    bt.direction === 'OUT'
                        ? `ยกเลิกโอนไปสาขา ${bt.branchName}`
                        : `ยกเลิกรับโอนจากสาขา ${bt.branchName}`;

                await tx.stockTransaction.create({
                    data: {
                        productId: item.productId,
                        warehouseId: whId,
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
        },
        { timeout: 30000 }
    );

    revalidatePath('/transfers');
    revalidatePath(`/transfers/branch/${id}`);
    revalidatePath('/products');
    revalidatePath('/reports');
}
