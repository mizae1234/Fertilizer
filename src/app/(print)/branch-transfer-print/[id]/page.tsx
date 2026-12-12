import { prisma } from '@/lib/prisma';
import { notFound } from 'next/navigation';
import { getServerUser } from '@/lib/server-auth';
import BranchTransferPrint from './BranchTransferPrint';

export const dynamic = 'force-dynamic';

export default async function BranchTransferPrintPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const user = await getServerUser();
    const isAdmin = user?.role === 'ADMIN';

    const [bt, defaultTemplate, shopInfo] = await Promise.all([
        prisma.branchTransfer.findFirst({
            where: { id, deletedAt: null },
            include: {
                warehouse: { select: { id: true, name: true, location: true } },
                createdBy: { select: { name: true } },
                cancelledBy: { select: { name: true } },
                items: {
                    include: {
                        product: { select: { id: true, name: true, code: true, unit: true } },
                        warehouse: { select: { name: true } },
                    },
                },
            },
        }),
        prisma.receiptTemplate.findFirst({ where: { isDefault: true } }),
        prisma.shopInfo.findUnique({ where: { id: 'shop-info' } }),
    ]);

    if (!bt) notFound();

    let template = defaultTemplate;
    if (!template) {
        template = await prisma.receiptTemplate.findFirst({
            orderBy: { createdAt: 'asc' },
        });
    }

    const btData = JSON.parse(JSON.stringify(bt));
    btData.totalAmount = isAdmin ? Number(bt.totalAmount) : 0;
    btData.items = btData.items.map((it: Record<string, unknown>) => ({
        ...it,
        unitCost: isAdmin ? Number(it.unitCost) : 0,
        totalCost: isAdmin ? Number(it.totalCost) : 0,
    }));

    const templateData = template ? JSON.parse(JSON.stringify(template)) : null;
    const shopInfoData = shopInfo ? JSON.parse(JSON.stringify(shopInfo)) : null;

    return (
        <BranchTransferPrint
            transfer={btData}
            template={templateData}
            shopInfo={shopInfoData}
            isAdmin={isAdmin}
        />
    );
}
