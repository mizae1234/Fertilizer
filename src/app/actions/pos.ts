'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { generateNumber } from '@/lib/generateNumber';
import { roundQty } from '@/lib/utils';

export async function createSaleFromPOS(data: {
    customerId?: string;
    items: {
        productId: string;
        warehouseId: string;
        quantity: number;
        unitPrice: number;
        points: number;
        conversionRate?: number;
        unitName?: string;
        itemDiscount?: number;
    }[];
    userId: string;
    payments: { method: string; amount: number; dueDate?: string; bankAccountId?: string; chequeNo?: string }[];
    notes?: string;
    discount?: number;
    vatRate?: number;
    cashReceived?: number;
    shiftId?: string;
}) {

    if (!data.userId) {
        throw new Error('ไม่พบผู้ใช้งาน กรุณาเข้าสู่ระบบใหม่');
    }

    const subtotal = data.items.reduce(
        (sum, item) => sum + item.quantity * item.unitPrice,
        0
    );
    const itemDiscountsTotal = data.items.reduce(
        (sum, item) => sum + (item.itemDiscount || 0),
        0
    );
    const billDiscount = data.discount || 0;
    const netBeforeVat = Math.max(0, Math.round((subtotal - itemDiscountsTotal - billDiscount) * 100) / 100);
    const vatRate = Math.max(0, Math.round((Number(data.vatRate) || 0) * 100) / 100);
    const vatAmount = vatRate > 0 ? Math.round(netBeforeVat * (vatRate / 100) * 100) / 100 : 0;
    const totalAmount = Math.round((netBeforeVat + vatAmount) * 100) / 100;

    // Validate payments sum
    const paymentSum = Math.round(data.payments.reduce((s, p) => s + p.amount, 0) * 100) / 100;
    if (Math.abs(paymentSum - totalAmount) > 0.01) {
        throw new Error(`ยอดชำระไม่ตรง: ยอดรวม ${totalAmount} แต่ชำระ ${paymentSum}`);
    }

    // Validate credit payments have due dates
    const creditPayment = data.payments.find(p => p.method === 'CREDIT');
    if (creditPayment && !creditPayment.dueDate) {
        throw new Error('กรุณาระบุวันครบกำหนดชำระสำหรับเครดิต');
    }

    // Only store cashReceived when there is an actual CASH payment component
    const cashPaymentTotal = Math.round(
        data.payments
            .filter(p => p.method === 'CASH')
            .reduce((s, p) => s + Number(p.amount || 0), 0) * 100
    ) / 100;
    const sanitizedCashReceived =
        cashPaymentTotal > 0 && data.cashReceived && data.cashReceived >= cashPaymentTotal
            ? data.cashReceived
            : null;

    // Determine paymentMethod label
    const paymentMethod = data.payments.length === 1
        ? data.payments[0].method
        : 'SPLIT';

    const totalPoints = Math.floor(data.items.reduce((sum, item) => sum + Math.floor(item.points || 0), 0));

    // Retry on saleNumber collision
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        const saleNumber = await generateNumber('SL');
        try {
            const sale = await prisma.$transaction(async (tx) => {
                // Fetch product.cost for each item — product.cost already reflects the user's
                // configured cost type (avg / last / custom) via updateProductCost
                const productCosts = await Promise.all(
                    data.items.map(async (item) => {
                        const product = await tx.product.findUnique({
                            where: { id: item.productId },
                            select: { cost: true },
                        });
                        return product ? Number(product.cost) : 0;
                    })
                );

                const newSale = await tx.sale.create({
                    data: {
                        saleNumber,
                        customerId: data.customerId || null,
                        status: 'APPROVED',
                        totalAmount,
                        totalPoints,
                        discount: itemDiscountsTotal + billDiscount,
                        vatRate,
                        vatAmount,
                        paymentMethod,
                        creditDueDate: creditPayment?.dueDate ? new Date(creditPayment.dueDate) : null,
                        payments: data.payments as any,
                        notes: data.notes || null,
                        cashReceived: sanitizedCashReceived,
                        createdById: data.userId,
                        shiftId: data.shiftId || null,
                        items: {
                            create: data.items.map((item, idx) => {
                                const qty = roundQty(item.quantity);
                                return {
                                    productId: item.productId,
                                    warehouseId: item.warehouseId,
                                    quantity: qty,
                                    unitPrice: item.unitPrice,
                                    unitCost: parseFloat(productCosts[idx].toFixed(2)),
                                    totalPrice: Math.round(qty * item.unitPrice * 100) / 100,
                                    discount: item.itemDiscount || 0,
                                    points: Math.floor(item.points || 0),
                                    unitName: item.unitName || null,
                                    conversionRate: item.conversionRate || 1,
                                };
                            }),
                        },
                    },
                });

                // Deduct stock + create stock transactions sequentially per item to avoid transaction deadlocks
                for (let idx = 0; idx < data.items.length; idx++) {
                    const item = data.items[idx];
                    const qty = roundQty(item.quantity);
                    const stockToDeduct = roundQty(qty * (item.conversionRate || 1));
                    
                    const destStock = await tx.productStock.findUnique({
                        where: {
                            productId_warehouseId: {
                                productId: item.productId,
                                warehouseId: item.warehouseId,
                            },
                        },
                    });
                    const currentAvgCost = destStock ? Number(destStock.avgCost) : 0;
                    const costToUse = productCosts[idx];

                    await tx.productStock.upsert({
                        where: {
                            productId_warehouseId: {
                                productId: item.productId,
                                warehouseId: item.warehouseId,
                            },
                        },
                        update: {
                            quantity: roundQty((destStock?.quantity ?? 0) - stockToDeduct),
                            ...(currentAvgCost === 0 ? { avgCost: costToUse } : {})
                        },
                        create: {
                            productId: item.productId,
                            warehouseId: item.warehouseId,
                            quantity: -stockToDeduct,
                            avgCost: costToUse,
                        },
                    });

                    await tx.stockTransaction.create({
                        data: {
                            productId: item.productId,
                            warehouseId: item.warehouseId,
                            type: 'SALE',
                            quantity: -stockToDeduct,
                            unitCost: parseFloat(productCosts[idx].toFixed(2)),
                            reference: saleNumber,
                            userId: data.userId,
                            notes: `ขายสินค้า ${saleNumber}${(item.conversionRate || 1) > 1 ? ` (${qty}×${item.conversionRate} = ${stockToDeduct} base unit)` : ''}`,
                        },
                    });
                }

                // Award customer points
                if (data.customerId && totalPoints > 0) {
                    await tx.customer.update({
                        where: { id: data.customerId },
                        data: { totalPoints: { increment: totalPoints } },
                    });

                    await tx.pointTransaction.create({
                        data: {
                            customerId: data.customerId,
                            points: totalPoints,
                            type: 'EARN',
                            reference: saleNumber,
                        },
                    });
                }

                return newSale;
            });

            // Serialize Decimal values before returning to client
            return { id: sale.id, saleNumber: sale.saleNumber, totalAmount: Number(sale.totalAmount) };
        } catch (e: any) {
            if (e.message?.includes('Unique constraint') && attempt < 2) {
                lastError = e;
                continue;
            }
            throw e;
        }
    }
    throw lastError || new Error('ไม่สามารถสร้างบิลขายได้ กรุณาลองใหม่');
}
