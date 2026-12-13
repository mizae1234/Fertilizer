import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerUser } from '@/lib/server-auth';
import { parseCustomerSearchTokens } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    const user = await getServerUser();
    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const search = searchParams.get('search') || '';
    const groupFilter = searchParams.get('group') || '';
    const tokens = parseCustomerSearchTokens(search);

    const where = {
        deletedAt: null,
        ...(tokens.length > 0
            ? {
                  AND: tokens.map((token) => {
                      const digits = token.replace(/\D/g, '');
                      return {
                          OR: [
                              { name: { contains: token, mode: 'insensitive' as const } },
                              { phone: { contains: token } },
                              ...(digits.length >= 3 && digits !== token
                                  ? [{ phone: { contains: digits } }]
                                  : []),
                          ],
                      };
                  }),
              }
            : {}),
        ...(groupFilter ? { customerGroupId: groupFilter } : {}),
    };

    const customers = await prisma.customer.findMany({
        where,
        include: {
            customerGroup: { select: { name: true } },
            sales: {
                where: { status: 'APPROVED', deletedAt: null },
                select: {
                    totalAmount: true,
                    createdAt: true,
                    saleReturns: {
                        select: { totalAmount: true },
                    },
                },
                orderBy: { createdAt: 'desc' },
            },
            pointTransactions: {
                select: {
                    type: true,
                    points: true,
                },
            },
        },
        orderBy: { createdAt: 'desc' },
    });

    const rows = customers.map((c) => {
        let netPurchaseTotal = 0;
        for (const s of c.sales) {
            const retSum = (s.saleReturns || []).reduce(
                (acc, sr) => acc + Number(sr.totalAmount || 0),
                0
            );
            netPurchaseTotal += Math.max(0, Number(s.totalAmount || 0) - retSum);
        }
        netPurchaseTotal = Math.round(netPurchaseTotal * 100) / 100;

        let earnedPoints = 0;
        let redeemedPoints = 0;
        for (const pt of c.pointTransactions) {
            if (pt.type === 'EARN' || pt.type === 'ADJUST_ADD') {
                earnedPoints += pt.points;
            } else if (pt.type === 'REDEEM') {
                redeemedPoints += Math.abs(pt.points);
            }
        }

        return {
            id: c.id,
            name: c.name,
            phone: c.phone || '',
            groupName: c.customerGroup?.name || '-',
            address: c.address || '',
            taxId: c.taxId || '',
            orderCount: c.sales.length,
            netPurchaseTotal,
            totalPoints: c.totalPoints,
            earnedPoints,
            redeemedPoints,
            lastPurchaseAt: c.sales[0]?.createdAt ? c.sales[0].createdAt.toISOString() : null,
            createdAt: c.createdAt.toISOString(),
        };
    });

    return NextResponse.json(rows);
}
