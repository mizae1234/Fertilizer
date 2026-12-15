import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET() {
    const warehouses = await prisma.warehouse.findMany({
        where: { deletedAt: null, isActive: true },
        orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
    });
    return NextResponse.json(warehouses);
}
