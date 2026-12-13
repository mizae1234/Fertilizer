import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerUser } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const user = await getServerUser();
    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const bt = await prisma.branchTransfer.findFirst({
        where: { id, deletedAt: null },
        include: {
            warehouse: { select: { id: true, name: true, location: true } },
            createdBy: { select: { name: true } },
            cancelledBy: { select: { name: true } },
            items: {
                include: {
                    product: {
                        select: {
                            id: true,
                            name: true,
                            code: true,
                            barcode: true,
                            unit: true,
                            costMethod: true,
                            productStocks: {
                                select: { warehouseId: true, quantity: true },
                            },
                        },
                    },
                    warehouse: { select: { id: true, name: true } },
                },
            },
        },
    });

    if (!bt) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const serialized = JSON.parse(JSON.stringify(bt));
    serialized.totalAmount = Number(bt.totalAmount);
    serialized.items = serialized.items.map((it: Record<string, unknown>) => ({
        ...it,
        unitCost: Number(it.unitCost),
        totalCost: Number(it.totalCost),
    }));

    if (user.role === 'STAFF') {
        serialized.totalAmount = 0;
        serialized.items = serialized.items.map((it: Record<string, unknown>) => ({
            ...it,
            unitCost: 0,
            totalCost: 0,
        }));
    }

    return NextResponse.json(serialized);
}
