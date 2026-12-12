import { prisma } from '@/lib/prisma';
import { notFound } from 'next/navigation';
import TransferPrint from './TransferPrint';

export const dynamic = 'force-dynamic';

export default async function TransferPrintPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;

    const [transfer, defaultTemplate, shopInfo] = await Promise.all([
        prisma.stockTransfer.findFirst({
            where: { id, deletedAt: null },
            include: {
                fromWarehouse: { select: { id: true, name: true, location: true } },
                toWarehouse: { select: { id: true, name: true, location: true } },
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

    if (!transfer) notFound();

    let template = defaultTemplate;
    if (!template) {
        template = await prisma.receiptTemplate.findFirst({
            orderBy: { createdAt: 'asc' },
        });
    }

    const transferData = JSON.parse(JSON.stringify(transfer));
    const templateData = template ? JSON.parse(JSON.stringify(template)) : null;
    const shopInfoData = shopInfo ? JSON.parse(JSON.stringify(shopInfo)) : null;

    return <TransferPrint transfer={transferData} template={templateData} shopInfo={shopInfoData} />;
}
