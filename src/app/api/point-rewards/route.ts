import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerUser } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
    const user = await getServerUser();
    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const activeOnly = searchParams.get('activeOnly') === '1';
    const yearStr = searchParams.get('year');
    const year = yearStr ? parseInt(yearStr, 10) : undefined;

    const rewards = await prisma.pointReward.findMany({
        where: {
            deletedAt: null,
            ...(activeOnly ? { isActive: true } : {}),
            ...(year && !isNaN(year) ? { year } : {}),
        },
        orderBy: [{ year: 'desc' }, { pointsCost: 'asc' }, { createdAt: 'asc' }],
    });

    return NextResponse.json(rewards);
}
