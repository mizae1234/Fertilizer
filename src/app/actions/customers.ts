'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { cleanSearchText, parseCustomerSearchTokens } from '@/lib/utils';
import { getServerUser } from '@/lib/server-auth';

export async function getCustomers(page = 1, search = '', groupId = '') {
    const perPage = 10;
    const tokens = parseCustomerSearchTokens(search);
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
        ...(groupId ? { customerGroupId: groupId } : {}),
    };

    const [customers, total] = await Promise.all([
        prisma.customer.findMany({
            where,
            include: { customerGroup: { select: { name: true } } },
            skip: (page - 1) * perPage,
            take: perPage,
            orderBy: { createdAt: 'desc' },
        }),
        prisma.customer.count({ where }),
    ]);

    return { customers, totalPages: Math.ceil(total / perPage) };
}

export async function createCustomer(data: {
    name: string;
    phone: string;
    customerGroupId: string;
    address?: string;
    taxId?: string;
}) {
    const customer = await prisma.customer.create({
        data: {
            name: cleanSearchText(data.name),
            phone: cleanSearchText(data.phone),
            customerGroupId: data.customerGroupId,
            address: data.address ? cleanSearchText(data.address) : null,
            taxId: data.taxId ? cleanSearchText(data.taxId) : null,
        },
    });
    revalidatePath('/customers');
    return customer;
}

export async function updateCustomer(
    id: string,
    data: { name: string; phone: string; customerGroupId: string; address?: string; taxId?: string }
) {
    await prisma.customer.update({
        where: { id },
        data: {
            name: cleanSearchText(data.name),
            phone: cleanSearchText(data.phone),
            customerGroupId: data.customerGroupId,
            address: data.address ? cleanSearchText(data.address) : null,
            taxId: data.taxId ? cleanSearchText(data.taxId) : null,
        },
    });
    revalidatePath('/customers');
}

export async function deleteCustomer(id: string) {
    // Check for existing transactions
    const [saleCount, quotationCount] = await Promise.all([
        prisma.sale.count({ where: { customerId: id } }),
        prisma.quotation.count({ where: { customerId: id } }),
    ]);

    const totalTx = saleCount + quotationCount;
    if (totalTx > 0) {
        const parts: string[] = [];
        if (saleCount) parts.push(`บิลขาย ${saleCount} รายการ`);
        if (quotationCount) parts.push(`ใบเสนอราคา ${quotationCount} รายการ`);
        throw new Error(`ไม่สามารถลบได้ — ลูกค้านี้มี transaction แล้ว: ${parts.join(', ')}`);
    }

    await prisma.customer.update({
        where: { id },
        data: { deletedAt: new Date() },
    });
    revalidatePath('/customers');
}

export async function redeemPoints(
    customerId: string,
    points: number,
    description: string,
    rewardId?: string
) {
    const user = await getServerUser();
    const pts = Math.floor(Number(points));
    if (!pts || pts <= 0) throw new Error('จำนวนแต้มต้องมากกว่า 0');
    if (!description.trim()) throw new Error('กรุณาเลือกของรางวัลหรือระบุหมายเหตุ');

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new Error('ไม่พบลูกค้า');
    if (customer.totalPoints < pts) throw new Error(`แต้มไม่พอ (มี ${customer.totalPoints} แต้ม)`);

    const noteWithActor = user?.name
        ? `${description.trim()} [ผู้ทำรายการ: ${user.name}]`
        : description.trim();

    await prisma.$transaction(async (tx) => {
        await tx.pointTransaction.create({
            data: {
                customerId,
                points: pts,
                type: 'REDEEM',
                reference: rewardId || null,
                description: noteWithActor,
            },
        });
        await tx.customer.update({
            where: { id: customerId },
            data: { totalPoints: { decrement: pts } },
        });
    });

    revalidatePath('/customers');
    revalidatePath(`/customers/${customerId}`);
    revalidatePath('/point-rewards');
}

export async function adjustCustomerPoints(
    customerId: string,
    mode: 'ADD' | 'DEDUCT' | 'SET',
    amount: number,
    reason: string
) {
    const user = await getServerUser();
    if (!user) throw new Error('กรุณาเข้าสู่ระบบใหม่');
    const cleanReason = reason?.trim();
    if (!cleanReason) throw new Error('กรุณาระบุเหตุผลการปรับแก้ไขแต้ม');

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new Error('ไม่พบลูกค้า');

    const oldPts = customer.totalPoints;
    const rawVal = Math.floor(Number(amount));
    if (isNaN(rawVal) || rawVal < 0) {
        throw new Error('จำนวนแต้มไม่ถูกต้อง');
    }

    let nextPts = oldPts;
    let txType: 'ADJUST_ADD' | 'ADJUST_DEDUCT' | 'RESET' = 'ADJUST_ADD';
    let txPoints = 0;
    let summaryDesc = '';

    if (mode === 'ADD') {
        if (rawVal <= 0) throw new Error('จำนวนแต้มที่เพิ่มต้องมากกว่า 0');
        nextPts = oldPts + rawVal;
        txType = 'ADJUST_ADD';
        txPoints = rawVal;
        summaryDesc = `ปรับเพิ่มแต้ม +${rawVal.toLocaleString()} (เดิม ${oldPts.toLocaleString()} → ใหม่ ${nextPts.toLocaleString()}) — ${cleanReason}`;
    } else if (mode === 'DEDUCT') {
        if (rawVal <= 0) throw new Error('จำนวนแต้มที่ลดต้องมากกว่า 0');
        if (rawVal > oldPts) {
            throw new Error(`แต้มที่จะลด (${rawVal.toLocaleString()}) มากกว่าแต้มคงเหลือ (${oldPts.toLocaleString()})`);
        }
        nextPts = oldPts - rawVal;
        txType = 'ADJUST_DEDUCT';
        txPoints = rawVal;
        summaryDesc = `ปรับลดแต้ม -${rawVal.toLocaleString()} (เดิม ${oldPts.toLocaleString()} → ใหม่ ${nextPts.toLocaleString()}) — ${cleanReason}`;
    } else {
        // mode === 'SET' (ล้างแต้มเป็น 0 หรือตั้งยอดแต้มใหม่)
        nextPts = rawVal;
        if (nextPts === oldPts) {
            throw new Error(`แต้มปัจจุบันของลูกค้าเป็น ${oldPts.toLocaleString()} แต้มอยู่แล้ว`);
        }
        if (nextPts === 0) {
            txType = 'RESET';
            txPoints = oldPts;
            summaryDesc = `ล้างแต้มเป็น 0 (เดิม ${oldPts.toLocaleString()} แต้ม) — ${cleanReason}`;
        } else if (nextPts > oldPts) {
            txType = 'ADJUST_ADD';
            txPoints = nextPts - oldPts;
            summaryDesc = `ตั้งยอดแต้มใหม่เป็น ${nextPts.toLocaleString()} (เดิม ${oldPts.toLocaleString()} แต้ม) — ${cleanReason}`;
        } else {
            txType = 'ADJUST_DEDUCT';
            txPoints = oldPts - nextPts;
            summaryDesc = `ตั้งยอดแต้มใหม่เป็น ${nextPts.toLocaleString()} (เดิม ${oldPts.toLocaleString()} แต้ม) — ${cleanReason}`;
        }
    }

    const fullDescription = `${summaryDesc} [โดย ${user.name}]`;

    await prisma.$transaction(async (tx) => {
        await tx.pointTransaction.create({
            data: {
                customerId,
                points: txPoints,
                type: txType,
                description: fullDescription,
            },
        });
        await tx.customer.update({
            where: { id: customerId },
            data: { totalPoints: nextPts },
        });
    });

    revalidatePath('/customers');
    revalidatePath(`/customers/${customerId}`);
    revalidatePath('/point-rewards');
    return { oldPoints: oldPts, newPoints: nextPts };
}

export async function getCustomerDetail(id: string) {
    const customer = await prisma.customer.findUnique({
        where: { id },
        include: {
            customerGroup: true,
            pointTransactions: {
                orderBy: { createdAt: 'desc' },
                take: 20,
            },
            sales: {
                orderBy: { createdAt: 'desc' },
                take: 10,
                include: {
                    items: {
                        include: { product: { select: { name: true } } },
                    },
                },
            },
        },
    });
    return customer;
}
