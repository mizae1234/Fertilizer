export interface RewardItem {
    id: string;
    name: string;
    pointsCost: number;
    year: number;
    description: string | null;
    isActive: boolean;
    createdAt: string;
}

export interface HistoryRecord {
    id: string;
    type: string;
    points: number;
    description: string | null;
    createdAt: string;
    customer: {
        id: string;
        name: string;
        phone: string;
        totalPoints: number;
        customerGroup: { name: string };
    };
}

export interface HistoryResponse {
    records: HistoryRecord[];
    total: number;
    totalPages: number;
    totalRedeemedPoints: number;
    totalRedeemCount: number;
}

export interface CustomerSearchItem {
    id: string;
    name: string;
    phone: string;
    totalPoints: number;
    customerGroup: { id: string; name: string };
}

export interface CustomerGroupOption {
    id: string;
    name: string;
}
