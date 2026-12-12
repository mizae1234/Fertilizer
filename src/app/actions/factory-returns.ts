'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { generateNumber } from '@/lib/generateNumber';
import { getServerUser } from '@/lib/server-auth';
import { roundQty } from '@/lib/utils';

export async function createFactoryReturn(data: {
    vendorId: string;
    items: {
        productId: string;
        warehouseId: string;
        quantity: number;
        unitCost: number;
    }[];
    senderName?: string;
    receiverName?: string;
    notes?: string;
    userId: string;
}) {
    if (!data.vendorId) throw new Error('กรุณาเลือกผู้ส่งสินค้า');
    if (!data.items.length) throw new Error('กรุณาเพิ่มรายการสินค้า');
    if (!data.userId) throw new Error('ไม่พบผู้ใช้งาน กรุณาเข้าสู่ระบบใหม่');

    const returnNumber = await generateNumber('FR');

    const result = await prisma.$transaction(async (tx) => {
        // Fetch actual product costs from the database
        const productCosts = await Promise.all(
            data.items.map(async (item) => {
                const product = await tx.product.findUnique({
                    where: { id: item.productId },
                    select: { cost: true },
                });
                return product ? Number(product.cost) : 0;
            })
        );

        const totalAmount = Math.round(data.items.reduce((sum, item, idx) => {
            const cost = productCosts[idx];
            return sum + roundQty(item.quantity) * cost;
        }, 0) * 100) / 100;

        const factoryReturn = await tx.factoryReturn.create({
            data: {
                returnNumber,
                vendorId: data.vendorId,
                totalAmount,
                notes: data.notes || null,
                senderName: data.senderName || null,
                receiverName: data.receiverName || null,
                createdById: data.userId,
                items: {
                    create: data.items.map((item, idx) => {
                        const cost = productCosts[idx];
                        const qty = roundQty(item.quantity);
                        return {
                            productId: item.productId,
                            warehouseId: item.warehouseId,
                            quantity: qty,
                            unitCost: cost,
                            totalCost: Math.round(qty * cost * 100) / 100,
                        };
                    }),
                },
            },
        });

        // Deduct stock + create stock transactions
        await Promise.all(data.items.map(async (item, idx) => {
            const costToUse = productCosts[idx];
            const qty = roundQty(item.quantity);
            const destStock = await tx.productStock.findUnique({
                where: {
                    productId_warehouseId: {
                        productId: item.productId,
                        warehouseId: item.warehouseId,
                    },
                },
            });
            const currentAvgCost = destStock ? Number(destStock.avgCost) : 0;

            await tx.productStock.upsert({
                where: {
                    productId_warehouseId: {
                        productId: item.productId,
                        warehouseId: item.warehouseId,
                    },
                },
                update: { 
                    quantity: roundQty((destStock?.quantity ?? 0) - qty),
                    ...(currentAvgCost === 0 ? { avgCost: costToUse } : {})
                },
                create: {
                    productId: item.productId,
                    warehouseId: item.warehouseId,
                    quantity: -qty,
                    avgCost: costToUse,
                },
            });

            await tx.stockTransaction.create({
                data: {
                    productId: item.productId,
                    warehouseId: item.warehouseId,
                    type: 'FACTORY_RETURN',
                    quantity: -qty,
                    unitCost: costToUse,
                    reference: returnNumber,
                    userId: data.userId,
                    notes: `เคลมคืนโรงงาน ${returnNumber}`,
                },
            });
        }));

        return factoryReturn;
    });

    revalidatePath('/factory-returns');
    return { id: result.id, returnNumber: result.returnNumber };
}

export async function getFactoryReturns(page = 1, from = '', to = '', search = '') {
    const perPage = 15;
    const where: Record<string, unknown> = { deletedAt: null };

    if (from || to) {
        where.createdAt = {};
        if (from) (where.createdAt as Record<string, unknown>).gte = new Date(from);
        if (to) (where.createdAt as Record<string, unknown>).lte = new Date(to + 'T23:59:59');
    }

    const trimmedSearch = search.trim();
    if (trimmedSearch) {
        const tokens = trimmedSearch.split(/\s+/).filter(Boolean);
        where.AND = tokens.map(token => ({
            OR: [
                { returnNumber: { contains: token, mode: 'insensitive' } },
                { vendor: { name: { contains: token, mode: 'insensitive' } } },
                { senderName: { contains: token, mode: 'insensitive' } },
                { receiverName: { contains: token, mode: 'insensitive' } },
                { notes: { contains: token, mode: 'insensitive' } },
                { createdBy: { name: { contains: token, mode: 'insensitive' } } },
                {
                    items: {
                        some: {
                            product: {
                                OR: [
                                    { name: { contains: token, mode: 'insensitive' } },
                                    { code: { contains: token, mode: 'insensitive' } },
                                ],
                            },
                        },
                    },
                },
            ],
        }));
    }

    const [records, total] = await Promise.all([
        prisma.factoryReturn.findMany({
            where,
            include: {
                vendor: { select: { name: true } },
                createdBy: { select: { name: true } },
                _count: { select: { items: true } },
            },
            skip: (page - 1) * perPage,
            take: perPage,
            orderBy: { createdAt: 'desc' },
        }),
        prisma.factoryReturn.count({ where }),
    ]);

    return { records, totalPages: Math.ceil(total / perPage), total };
}

export async function cancelFactoryReturn(id: string) {
    const user = await getServerUser();
    if (!user) throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    if (user.role !== 'ADMIN') {
        throw new Error('ไม่มีสิทธิ์ยกเลิกใบเคลมคืน (เฉพาะ ADMIN เท่านั้น)');
    }

    const fr = await prisma.factoryReturn.findUnique({
        where: { id },
        include: { items: true },
    });
    if (!fr || fr.deletedAt) throw new Error('ไม่พบรายการเคลมคืน');
    if (fr.status === 'CANCELLED') throw new Error('รายการนี้ถูกยกเลิกแล้ว');

    await prisma.$transaction(
        async (tx) => {
            const claimed = await tx.factoryReturn.updateMany({
                where: { id, status: { not: 'CANCELLED' }, deletedAt: null },
                data: { status: 'CANCELLED' },
            });
            if (claimed.count === 0) {
                throw new Error('รายการนี้ถูกยกเลิกไปแล้ว กรุณารีเฟรชหน้าจอ');
            }

            const dbAdmin = await tx.user.findUnique({
                where: { id: user.userId },
                select: { id: true },
            });
            const actorUserId = dbAdmin ? dbAdmin.id : fr.createdById;

            const restoreGroups = new Map<
                string,
                { productId: string; warehouseId: string; restoreQty: number; fallbackCost: number }
            >();

            for (const item of fr.items) {
                const qty = roundQty(Math.abs(Number(item.quantity)));
                if (qty <= 0) continue;
                const key = `${item.productId}_${item.warehouseId}`;
                const existingGroup = restoreGroups.get(key);
                if (existingGroup) {
                    existingGroup.restoreQty = roundQty(existingGroup.restoreQty + qty);
                } else {
                    restoreGroups.set(key, {
                        productId: item.productId,
                        warehouseId: item.warehouseId,
                        restoreQty: qty,
                        fallbackCost: Number(item.unitCost) || 0,
                    });
                }
            }

            for (const group of restoreGroups.values()) {
                const curStock = await tx.productStock.findUnique({
                    where: {
                        productId_warehouseId: {
                            productId: group.productId,
                            warehouseId: group.warehouseId,
                        },
                    },
                });

                await tx.productStock.upsert({
                    where: {
                        productId_warehouseId: {
                            productId: group.productId,
                            warehouseId: group.warehouseId,
                        },
                    },
                    update: {
                        quantity: roundQty((curStock?.quantity ?? 0) + group.restoreQty),
                    },
                    create: {
                        productId: group.productId,
                        warehouseId: group.warehouseId,
                        quantity: group.restoreQty,
                        avgCost: group.fallbackCost,
                        lastCost: group.fallbackCost,
                    },
                });
            }

            const txRows = fr.items
                .map((item) => {
                    const qtyToRestore = roundQty(Math.abs(Number(item.quantity)));
                    if (qtyToRestore <= 0) return null;
                    return {
                        productId: item.productId,
                        warehouseId: item.warehouseId,
                        type: 'FACTORY_RETURN' as const,
                        quantity: qtyToRestore,
                        unitCost: item.unitCost,
                        reference: fr.returnNumber,
                        userId: actorUserId,
                        notes: `ยกเลิกเคลมคืนโรงงาน ${fr.returnNumber}`,
                    };
                })
                .filter((r): r is NonNullable<typeof r> => r !== null);

            if (txRows.length > 0) {
                await tx.stockTransaction.createMany({ data: txRows });
            }
        },
        { timeout: 30000 }
    );

    revalidatePath('/factory-returns');
    revalidatePath(`/factory-returns/${id}`);
    revalidatePath('/products');
    revalidatePath('/reports');
}
