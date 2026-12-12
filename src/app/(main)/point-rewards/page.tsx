import { prisma } from '@/lib/prisma';
import { isServerAdmin } from '@/lib/server-auth';
import { getPointRewards, getRedemptionHistory } from '@/app/actions/point-rewards';
import PointRewardsClient from './PointRewardsClient';

export const dynamic = 'force-dynamic';

export default async function PointRewardsPage() {
    const [adminUser, rewardsData, historyData, customerGroups] = await Promise.all([
        isServerAdmin(),
        getPointRewards(),
        getRedemptionHistory({ page: 1, typeFilter: 'REDEEM' }),
        prisma.customerGroup.findMany({
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
        }),
    ]);

    return (
        <PointRewardsClient
            initialRewards={JSON.parse(JSON.stringify(rewardsData.rewards))}
            initialHistory={JSON.parse(JSON.stringify(historyData))}
            customerGroups={customerGroups}
            isAdmin={adminUser}
        />
    );
}
