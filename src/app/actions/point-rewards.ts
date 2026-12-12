'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { getServerUser } from '@/lib/server-auth';

async function requireAuthUser() {
    const user = await getServerUser();
    if (!user) throw new Error('กรุณาเข้าสู่ระบบใหม่');
    return user;
}

async function requireAdminUser() {
    const user = await getServerUser();
    if (!user || user.role !== 'ADMIN') {
        throw new Error('ไม่มีสิทธิ์ทำรายการ (เฉพาะผู้ดูแลระบบ ADMIN เท่านั้น)');
    }
    return user;
}

export async function getPointRewards(params?: {
    year?: number;
    activeOnly?: boolean;
    search?: string;
}) {
    await requireAuthUser();
    const currentThaiYear = new Date().getFullYear() + 543;
    const search = params?.search?.trim() || '';

    const where: Record<string, unknown> = {
        deletedAt: null,
        ...(params?.year ? { year: params.year } : {}),
        ...(params?.activeOnly ? { isActive: true } : {}),
        ...(search
            ? {
                  OR: [
                      { name: { contains: search, mode: 'insensitive' } },
                      { description: { contains: search, mode: 'insensitive' } },
                  ],
              }
            : {}),
    };

    const [rewards, distinctYears] = await Promise.all([
        prisma.pointReward.findMany({
            where,
            orderBy: [{ year: 'desc' }, { pointsCost: 'asc' }, { createdAt: 'asc' }],
        }),
        prisma.pointReward.findMany({
            where: { deletedAt: null },
            select: { year: true },
            distinct: ['year'],
            orderBy: { year: 'desc' },
        }),
    ]);

    const yearSet = new Set<number>([currentThaiYear, ...distinctYears.map(y => y.year)]);
    const availableYears = Array.from(yearSet).sort((a, b) => b - a);

    return { rewards, availableYears };
}

export async function createPointReward(data: {
    name: string;
    pointsCost: number;
    year?: number;
    description?: string;
    isActive?: boolean;
}) {
    await requireAuthUser();
    const cleanName = data.name?.trim();
    if (!cleanName) throw new Error('กรุณาระบุชื่อของรางวัล');
    const pts = Math.floor(Number(data.pointsCost));
    if (!pts || pts <= 0) throw new Error('จำนวนแต้มที่ใช้แลกต้องมากกว่า 0');
    const yr = data.year ? Math.floor(Number(data.year)) : new Date().getFullYear() + 543;

    const reward = await prisma.pointReward.create({
        data: {
            name: cleanName,
            pointsCost: pts,
            year: yr,
            description: data.description?.trim() || null,
            isActive: data.isActive ?? true,
        },
    });

    revalidatePath('/point-rewards');
    revalidatePath('/customers');
    return reward;
}

export async function updatePointReward(
    id: string,
    data: {
        name: string;
        pointsCost: number;
        year?: number;
        description?: string;
        isActive?: boolean;
    }
) {
    await requireAuthUser();
    const cleanName = data.name?.trim();
    if (!cleanName) throw new Error('กรุณาระบุชื่อของรางวัล');
    const pts = Math.floor(Number(data.pointsCost));
    if (!pts || pts <= 0) throw new Error('จำนวนแต้มที่ใช้แลกต้องมากกว่า 0');

    const reward = await prisma.pointReward.update({
        where: { id },
        data: {
            name: cleanName,
            pointsCost: pts,
            ...(data.year ? { year: Math.floor(Number(data.year)) } : {}),
            description: data.description?.trim() || null,
            ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        },
    });

    revalidatePath('/point-rewards');
    revalidatePath('/customers');
    return reward;
}

export async function togglePointRewardActive(id: string, isActive: boolean) {
    await requireAuthUser();
    await prisma.pointReward.update({
        where: { id },
        data: { isActive },
    });
    revalidatePath('/point-rewards');
}

export async function deletePointReward(id: string) {
    await requireAuthUser();
    await prisma.pointReward.update({
        where: { id },
        data: { deletedAt: new Date(), isActive: false },
    });
    revalidatePath('/point-rewards');
}

export async function getRedemptionHistory(params?: {
    page?: number;
    search?: string;
    from?: string;
    to?: string;
    typeFilter?: 'REDEEM' | 'ADJUST' | 'ALL';
}) {
    await requireAuthUser();
    const page = Math.max(1, params?.page || 1);
    const perPage = 15;
    const search = params?.search?.trim() || '';
    const typeFilter = params?.typeFilter || 'REDEEM';

    const typeClause =
        typeFilter === 'REDEEM'
            ? { type: 'REDEEM' }
            : typeFilter === 'ADJUST'
              ? { type: { in: ['ADJUST_ADD', 'ADJUST_DEDUCT', 'RESET'] } }
              : { type: { in: ['REDEEM', 'ADJUST_ADD', 'ADJUST_DEDUCT', 'RESET'] } };

    const dateFilter: Record<string, Date> = {};
    if (params?.from) dateFilter.gte = new Date(params.from);
    if (params?.to) {
        const end = new Date(params.to);
        end.setHours(23, 59, 59, 999);
        dateFilter.lte = end;
    }

    const where: Record<string, unknown> = {
        ...typeClause,
        customer: { deletedAt: null },
        ...(Object.keys(dateFilter).length > 0 ? { createdAt: dateFilter } : {}),
    };

    if (search) {
        const tokens = search.split(/\s+/).filter(Boolean);
        where.AND = tokens.map(tok => ({
            OR: [
                { description: { contains: tok, mode: 'insensitive' } },
                { customer: { name: { contains: tok, mode: 'insensitive' } } },
                { customer: { phone: { contains: tok } } },
            ],
        }));
    }

    const redeemAggWhere: Record<string, unknown> = {
        ...where,
        type: 'REDEEM',
    };

    const [records, total, redeemAgg] = await Promise.all([
        prisma.pointTransaction.findMany({
            where,
            include: {
                customer: {
                    select: {
                        id: true,
                        name: true,
                        phone: true,
                        totalPoints: true,
                        customerGroup: { select: { name: true } },
                    },
                },
            },
            orderBy: { createdAt: 'desc' },
            skip: (page - 1) * perPage,
            take: perPage,
        }),
        prisma.pointTransaction.count({ where }),
        prisma.pointTransaction.aggregate({
            where: redeemAggWhere,
            _sum: { points: true },
            _count: true,
        }),
    ]);

    return {
        records,
        total,
        totalPages: Math.ceil(total / perPage),
        totalRedeemedPoints: Number(redeemAgg._sum.points || 0),
        totalRedeemCount: redeemAgg._count,
    };
}

export async function getBulkResetPreview(customerGroupId?: string) {
    await requireAdminUser();
    const where = {
        deletedAt: null,
        totalPoints: { gt: 0 },
        ...(customerGroupId ? { customerGroupId } : {}),
    };
    const agg = await prisma.customer.aggregate({
        where,
        _count: true,
        _sum: { totalPoints: true },
    });
    return {
        customerCount: agg._count,
        totalPoints: Number(agg._sum.totalPoints || 0),
    };
}

export async function bulkResetCustomerPoints(params: {
    customerGroupId?: string;
    reason: string;
}) {
    const admin = await requireAdminUser();
    const cleanReason = params.reason?.trim();
    if (!cleanReason) {
        throw new Error('กรุณาระบุเหตุผลการล้างแต้ม (เช่น ล้างแต้มสะสมประจำปี 2569)');
    }

    const targets = await prisma.customer.findMany({
        where: {
            deletedAt: null,
            totalPoints: { gt: 0 },
            ...(params.customerGroupId ? { customerGroupId: params.customerGroupId } : {}),
        },
        select: { id: true, totalPoints: true },
    });

    if (targets.length === 0) {
        return { resetCount: 0, totalPointsCleared: 0 };
    }

    const totalPointsCleared = targets.reduce((s, c) => s + c.totalPoints, 0);

    await prisma.$transaction(async (tx) => {
        await tx.pointTransaction.createMany({
            data: targets.map(c => ({
                customerId: c.id,
                points: c.totalPoints,
                type: 'RESET',
                description: `ล้างแต้มเป็น 0 (เดิม ${c.totalPoints.toLocaleString()} แต้ม) — ${cleanReason} [โดย ${admin.name}]`,
            })),
        });

        await tx.customer.updateMany({
            where: { id: { in: targets.map(c => c.id) } },
            data: { totalPoints: 0 },
        });
    });

    revalidatePath('/customers');
    revalidatePath('/point-rewards');
    return {
        resetCount: targets.length,
        totalPointsCleared,
    };
}
