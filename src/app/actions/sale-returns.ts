'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { generateNumber } from '@/lib/generateNumber';
import { roundQty } from '@/lib/utils';

export async function createSaleReturn(data: {
    saleId: string;
    reason?: string;
    userId: string;
    items: {
        saleItemId: string;
        productId: string;
        warehouseId: string;
        quantity: number;
        unitPrice: number;
    }[];
}) {
    if (!data.userId) throw new Error('ไม่พบผู้ใช้งาน กรุณาเข้าสู่ระบบใหม่');
    if (!data.items.length) throw new Error('กรุณาเลือกสินค้าที่ต้องการคืน');

    // Validate sale exists and is APPROVED
    const sale = await prisma.sale.findUnique({
        where: { id: data.saleId },
        include: {
            items: true,
            saleReturns: { include: { items: true } },
        },
    });
    if (!sale) throw new Error('ไม่พบบิลขาย');
    if (sale.status !== 'APPROVED') throw new Error('สามารถคืนสินค้าได้เฉพาะบิลที่อนุมัติแล้ว');

    // Calculate already-returned quantities per saleItem
    const returnedMap = new Map<string, number>();
    for (const sr of sale.saleReturns) {
        for (const ri of sr.items) {
            returnedMap.set(ri.saleItemId, (returnedMap.get(ri.saleItemId) || 0) + ri.quantity);
        }
    }

    // Validate return quantities
    for (const item of data.items) {
        if (item.quantity <= 0) throw new Error('จำนวนคืนต้องมากกว่า 0');
        const saleItem = sale.items.find(si => si.id === item.saleItemId);
        if (!saleItem) throw new Error('ไม่พบรายการสินค้าในบิล');
        const alreadyReturned = returnedMap.get(item.saleItemId) || 0;
        const maxReturnable = roundQty(saleItem.quantity - alreadyReturned);
        if (roundQty(item.quantity) > maxReturnable + 0.0001) {
            throw new Error(`สินค้าคืนได้อีกสูงสุด ${maxReturnable} ชิ้น (คืนไปแล้ว ${roundQty(alreadyReturned)})`);
        }
    }

    const totalAmount = Math.round(data.items.reduce((sum, i) => sum + roundQty(i.quantity) * i.unitPrice, 0) * 100) / 100;

    // Retry on unique collision
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        const returnNumber = await generateNumber('RT');
        try {
            const saleReturn = await prisma.$transaction(async (tx) => {
                // Create sale return
                const newReturn = await tx.saleReturn.create({
                    data: {
                        returnNumber,
                        saleId: data.saleId,
                        reason: data.reason || null,
                        totalAmount,
                        createdById: data.userId,
                        items: {
                            create: data.items.map(i => {
                                const qty = roundQty(i.quantity);
                                return {
                                    saleItemId: i.saleItemId,
                                    productId: i.productId,
                                    warehouseId: i.warehouseId,
                                    quantity: qty,
                                    unitPrice: i.unitPrice,
                                    totalPrice: Math.round(qty * i.unitPrice * 100) / 100,
                                };
                            }),
                        },
                    },
                });

                // Restore stock + create StockTransaction for each item
                await Promise.all(data.items.map(async (item) => {
                    const saleItem = sale.items.find(si => si.id === item.saleItemId);
                    const rate = saleItem ? Number(saleItem.conversionRate ?? 1) : 1;
                    const qty = roundQty(item.quantity);
                    const baseQtyToRestore = roundQty(qty * rate);

                    const costToUse = saleItem ? Number(saleItem.unitCost) : Number(item.unitPrice);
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
                            quantity: roundQty((destStock?.quantity ?? 0) + baseQtyToRestore),
                            ...(currentAvgCost === 0 ? { avgCost: costToUse } : {})
                        },
                        create: {
                            productId: item.productId,
                            warehouseId: item.warehouseId,
                            quantity: baseQtyToRestore,
                            avgCost: costToUse,
                        },
                    });

                    await tx.stockTransaction.create({
                        data: {
                            productId: item.productId,
                            warehouseId: item.warehouseId,
                            type: 'SALE_RETURN',
                            quantity: baseQtyToRestore,
                            unitCost: item.unitPrice,
                            reference: returnNumber,
                            userId: data.userId,
                            notes: `คืนสินค้า ${returnNumber} (จากบิล ${sale.saleNumber})${rate > 1 ? ` (${item.quantity}×${rate} = ${baseQtyToRestore} base unit)` : ''}`,
                        },
                    });
                }));

                // Create audit log
                await tx.saleEditLog.create({
                    data: {
                        saleId: data.saleId,
                        userId: data.userId,
                        action: 'RETURN',
                        changes: {
                            returnNumber,
                            reason: data.reason || null,
                            totalAmount,
                            items: data.items.map(i => ({
                                productId: i.productId,
                                quantity: i.quantity,
                                unitPrice: i.unitPrice,
                            })),
                        },
                    },
                });

                // Deduct totalAmount and totalPoints from the sale
                const returnPoints = data.items.reduce((sum, ri) => {
                    const saleItem = sale.items.find(si => si.id === ri.saleItemId);
                    if (!saleItem || saleItem.quantity === 0) return sum;
                    // Proportional points: (returnQty / saleItemQty) * saleItemPoints
                    return sum + Math.round((ri.quantity / saleItem.quantity) * Number(saleItem.points));
                }, 0);

                const saleVatRate = Number(sale.vatRate || 0);
                const oldVatAmount = Number(sale.vatAmount || 0);
                const netBeforeVatBeforeReturn = Math.max(
                    0,
                    Math.round((Number(sale.totalAmount) - oldVatAmount) * 100) / 100
                );
                const nextNetBeforeVat = Math.max(
                    0,
                    Math.round((netBeforeVatBeforeReturn - totalAmount) * 100) / 100
                );
                const nextVatAmount =
                    saleVatRate > 0
                        ? Math.round(nextNetBeforeVat * (saleVatRate / 100) * 100) / 100
                        : 0;
                const newTotalAmount =
                    saleVatRate > 0
                        ? Math.round((nextNetBeforeVat + nextVatAmount) * 100) / 100
                        : Math.max(0, Math.round((Number(sale.totalAmount) - totalAmount) * 100) / 100);

                // Check remaining debt balance after this return
                const [debtPayments, debtInterests] = await Promise.all([
                    tx.debtPayment.findMany({ where: { saleId: data.saleId } }),
                    tx.debtInterest.findMany({ where: { saleId: data.saleId } }),
                ]);
                const totalInterest = debtInterests.reduce((s, di) => s + Number(di.amount), 0);
                const grandTotal = newTotalAmount + totalInterest;

                let initialNonCredit = 0;
                if (sale.payments && Array.isArray(sale.payments)) {
                    for (const p of sale.payments as { method: string; amount: number }[]) {
                        if (p.method !== 'CREDIT') initialNonCredit += Number(p.amount);
                    }
                }
                const debtPaid = debtPayments
                    .filter(dp => dp.method !== 'CREDIT')
                    .reduce((s, dp) => s + Number(dp.amount), 0);
                const totalPaid = initialNonCredit + debtPaid;
                const remaining = grandTotal - totalPaid;
                const isPaidOff = remaining <= 0.01;

                await tx.sale.update({
                    where: { id: data.saleId },
                    data: {
                        totalAmount: newTotalAmount,
                        ...(saleVatRate > 0 ? { vatAmount: nextVatAmount } : {}),
                        totalPoints: { decrement: returnPoints },
                        ...(isPaidOff && (sale.paymentMethod === 'CREDIT' || sale.paymentMethod === 'SPLIT')
                            ? { paymentMethod: 'PAID' }
                            : {}),
                    },
                });

                // Deduct points from customer if applicable
                if (sale.customerId && returnPoints > 0) {
                    await tx.customer.update({
                        where: { id: sale.customerId },
                        data: { totalPoints: { decrement: returnPoints } },
                    });
                }

                return newReturn;
            });

            revalidatePath('/sales');
            revalidatePath('/overdue-bills');
            revalidatePath(`/overdue-bills/${data.saleId}`);
            revalidatePath(`/sales/${data.saleId}`);
            revalidatePath('/reports');
            return { id: saleReturn.id, returnNumber: saleReturn.returnNumber };
        } catch (e: any) {
            if (e.message?.includes('Unique constraint') && attempt < 2) {
                lastError = e;
                continue;
            }
            throw e;
        }
    }
    throw lastError || new Error('ไม่สามารถสร้างใบคืนสินค้าได้ กรุณาลองใหม่');
}

export async function getSaleReturns(saleId: string) {
    return prisma.saleReturn.findMany({
        where: { saleId },
        include: {
            createdBy: { select: { name: true } },
            items: {
                include: {
                    product: { select: { name: true, code: true, unit: true } },
                    warehouse: { select: { name: true } },
                },
            },
        },
        orderBy: { createdAt: 'desc' },
    });
}

export async function getSaleReturnReport({
    page = 1,
    perPage = 15,
    dateFrom = '',
    dateTo = '',
    search = '',
}: {
    page?: number;
    perPage?: number;
    dateFrom?: string;
    dateTo?: string;
    search?: string;
} = {}) {
    const where: any = {};

    if (dateFrom || dateTo) {
        where.createdAt = {};
        if (dateFrom) where.createdAt.gte = new Date(dateFrom);
        if (dateTo) where.createdAt.lte = new Date(dateTo + 'T23:59:59.999');
    }

    if (search && search.trim()) {
        const q = search.trim();
        where.OR = [
            { returnNumber: { contains: q, mode: 'insensitive' } },
            { reason: { contains: q, mode: 'insensitive' } },
            { sale: { saleNumber: { contains: q, mode: 'insensitive' } } },
            { sale: { customer: { name: { contains: q, mode: 'insensitive' } } } },
            { items: { some: { product: { name: { contains: q, mode: 'insensitive' } } } } },
            { items: { some: { product: { code: { contains: q, mode: 'insensitive' } } } } },
        ];
    }

    const [records, total, agg, itemAgg] = await Promise.all([
        prisma.saleReturn.findMany({
            where,
            include: {
                createdBy: { select: { id: true, name: true } },
                sale: {
                    select: {
                        id: true,
                        saleNumber: true,
                        customer: { select: { id: true, name: true, phone: true } },
                    },
                },
                items: {
                    include: {
                        product: { select: { id: true, name: true, code: true, unit: true } },
                        warehouse: { select: { id: true, name: true } },
                    },
                },
            },
            skip: (page - 1) * perPage,
            take: perPage,
            orderBy: { createdAt: 'desc' },
        }),
        prisma.saleReturn.count({ where }),
        prisma.saleReturn.aggregate({
            where,
            _sum: { totalAmount: true },
        }),
        prisma.saleReturnItem.aggregate({
            where: {
                saleReturn: where,
            },
            _sum: {
                quantity: true,
            },
        }),
    ]);

    const serializedRecords = records.map(r => ({
        ...r,
        totalAmount: Number(r.totalAmount),
        items: r.items.map(i => ({
            ...i,
            unitPrice: Number(i.unitPrice),
            totalPrice: Number(i.totalPrice),
        })),
    }));

    return {
        records: serializedRecords,
        total,
        totalPages: Math.ceil(total / perPage) || 1,
        totalAmount: Number(agg._sum.totalAmount || 0),
        totalQty: Number(itemAgg._sum.quantity || 0),
    };
}
