'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import * as XLSX from 'xlsx';

interface ExportedCustomerRow {
    name: string;
    phone: string;
    groupName: string;
    address: string;
    taxId: string;
    orderCount: number;
    netPurchaseTotal: number;
    totalPoints: number;
    earnedPoints: number;
    redeemedPoints: number;
    lastPurchaseAt: string | null;
    createdAt: string;
}

export default function ExportCustomersButton() {
    const [loading, setLoading] = useState(false);
    const currentParams = useSearchParams();

    const handleExport = async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            const search = currentParams.get('search');
            const group = currentParams.get('group');
            if (search) params.set('search', search);
            if (group) params.set('group', group);

            const res = await fetch(`/api/customers/export?${params.toString()}`);
            if (!res.ok) throw new Error('Export failed');
            const customers: ExportedCustomerRow[] = await res.json();

            const rows = customers.map((c, idx) => ({
                'ลำดับ': idx + 1,
                'ชื่อลูกค้า': c.name,
                'เบอร์โทร': c.phone || '-',
                'กลุ่มลูกค้า': c.groupName,
                'จำนวนบิลซื้อ': c.orderCount,
                'ยอดซื้อรวมสุทธิ (บาท)': c.netPurchaseTotal,
                'แต้มสะสมคงเหลือ': c.totalPoints,
                'แต้มที่ได้รับสะสม': c.earnedPoints,
                'แต้มที่ใช้แลกสะสม': c.redeemedPoints,
                'ซื้อล่าสุดเมื่อ': c.lastPurchaseAt
                    ? new Date(c.lastPurchaseAt).toLocaleDateString('th-TH')
                    : '-',
                'ที่อยู่': c.address || '-',
                'เลขผู้เสียภาษี': c.taxId || '-',
                'วันที่สมัคร': new Date(c.createdAt).toLocaleDateString('th-TH'),
            }));

            const ws = XLSX.utils.json_to_sheet(rows);
            ws['!cols'] = [
                { wch: 8 },
                { wch: 28 },
                { wch: 15 },
                { wch: 16 },
                { wch: 13 },
                { wch: 20 },
                { wch: 16 },
                { wch: 16 },
                { wch: 16 },
                { wch: 15 },
                { wch: 30 },
                { wch: 18 },
                { wch: 14 },
            ];

            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'รายชื่อลูกค้า');

            const dateStr = new Date().toISOString().slice(0, 10);
            const groupSuffix =
                group && customers.length > 0 ? `_${customers[0].groupName}` : '';
            XLSX.writeFile(wb, `ข้อมูลลูกค้า${groupSuffix}_${dateStr}.xlsx`);
        } catch (err) {
            console.error('Export customers failed:', err);
        } finally {
            setLoading(false);
        }
    };

    return (
        <button
            type="button"
            onClick={handleExport}
            disabled={loading}
            className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 font-medium text-sm hover:bg-gray-50 disabled:opacity-50 transition-colors shadow-xs"
        >
            {loading ? '⏳ กำลังส่งออก...' : '📥 Export Excel'}
        </button>
    );
}
