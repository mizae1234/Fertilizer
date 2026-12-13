'use client';

import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { formatDate, formatDateTime, roundQty } from '@/lib/utils';
import type {
    CustomerPointTx,
    CustomerSaleRecord,
} from '@/components/customers/CustomerHistoryTabs';

interface ExportSingleCustomerButtonProps {
    customer: {
        name: string;
        phone: string;
        totalPoints: number;
        address: string | null;
        taxId: string | null;
        createdAt: string;
        customerGroup: { name: string };
        sales: CustomerSaleRecord[];
        pointTransactions: CustomerPointTx[];
    };
    dateFrom?: string;
    dateTo?: string;
}

function pointTxTypeLabel(type: string): string {
    switch (type) {
        case 'EARN':
            return 'ได้รับแต้มจากการซื้อ';
        case 'REDEEM':
            return 'แลกของรางวัล / ใช้แต้ม';
        case 'ADJUST_ADD':
            return 'ปรับเพิ่มแต้ม';
        case 'ADJUST_DEDUCT':
            return 'ปรับลดแต้ม';
        case 'RESET':
            return 'ล้างแต้มสะสม';
        default:
            return type;
    }
}

export default function ExportSingleCustomerButton({
    customer,
    dateFrom,
    dateTo,
}: ExportSingleCustomerButtonProps) {
    const [exporting, setExporting] = useState(false);

    const handleExport = () => {
        setExporting(true);
        try {
            const approvedSales = customer.sales.filter((s) => s.status === 'APPROVED');
            const totalPurchase = Math.round(
                approvedSales.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0) * 100
            ) / 100;
            const totalEarned = customer.pointTransactions
                .filter((pt) => pt.type === 'EARN' || pt.type === 'ADJUST_ADD')
                .reduce((sum, pt) => sum + pt.points, 0);
            const totalRedeemed = customer.pointTransactions
                .filter((pt) => pt.type === 'REDEEM')
                .reduce((sum, pt) => sum + Math.abs(pt.points), 0);

            const periodLabel =
                dateFrom || dateTo
                    ? `${dateFrom ? formatDate(dateFrom) : 'เริ่มต้น'} ถึง ${dateTo ? formatDate(dateTo) : 'ปัจจุบัน'}`
                    : 'ทั้งหมด';

            // 1) Aggregate products purchased by this customer
            const prodMap = new Map<
                string,
                { code: string; name: string; unit: string; qty: number; amount: number; bills: number }
            >();
            for (const sale of approvedSales) {
                const seenInBill = new Set<string>();
                for (const it of sale.items) {
                    const key = it.product.code || it.product.name;
                    const qty = roundQty(Number(it.quantity) || 0);
                    const lineAmt = Math.round(qty * Number(it.unitPrice || 0) * 100) / 100;
                    const existing = prodMap.get(key);
                    if (existing) {
                        existing.qty = roundQty(existing.qty + qty);
                        existing.amount = Math.round((existing.amount + lineAmt) * 100) / 100;
                        if (!seenInBill.has(key)) {
                            existing.bills += 1;
                            seenInBill.add(key);
                        }
                    } else {
                        seenInBill.add(key);
                        prodMap.set(key, {
                            code: it.product.code,
                            name: it.product.name,
                            unit: it.product.unit || '',
                            qty,
                            amount: lineAmt,
                            bills: 1,
                        });
                    }
                }
            }
            const productSummaryRows = Array.from(prodMap.values())
                .sort((a, b) => b.amount - a.amount)
                .map((p, idx) => ({
                    'ลำดับ': idx + 1,
                    'รหัสสินค้า': p.code,
                    'ชื่อสินค้า': p.name,
                    'จำนวนครั้งที่ซื้อ (บิล)': p.bills,
                    'จำนวนที่ซื้อรวม': p.qty,
                    'หน่วย': p.unit || '-',
                    'ยอดซื้อรวม (บาท)': p.amount,
                }));

            // 2) Detailed purchase rows per bill & item
            const billItemRows: Record<string, string | number>[] = [];
            for (const sale of approvedSales) {
                if (!sale.items || sale.items.length === 0) {
                    billItemRows.push({
                        'วันที่': formatDate(sale.createdAt),
                        'เลขที่บิล': sale.saleNumber,
                        'รหัสสินค้า': '-',
                        'ชื่อสินค้า': '-',
                        'คลัง': '-',
                        'จำนวน': 0,
                        'หน่วย': '-',
                        'ราคา/หน่วย': 0,
                        'รวมรายการ (บาท)': 0,
                        'ยอดสุทธิบิล (บาท)': Number(sale.totalAmount || 0),
                        'แต้มที่ได้ในบิล': sale.totalPoints || 0,
                    });
                    continue;
                }
                sale.items.forEach((it, idx) => {
                    const qty = roundQty(Number(it.quantity) || 0);
                    const unitPrice = Number(it.unitPrice || 0);
                    billItemRows.push({
                        'วันที่': formatDate(sale.createdAt),
                        'เลขที่บิล': sale.saleNumber,
                        'รหัสสินค้า': it.product.code,
                        'ชื่อสินค้า': it.product.name,
                        'คลัง': it.warehouse?.name || '-',
                        'จำนวน': qty,
                        'หน่วย': it.product.unit || '-',
                        'ราคา/หน่วย': unitPrice,
                        'รวมรายการ (บาท)': Math.round(qty * unitPrice * 100) / 100,
                        'ยอดสุทธิบิล (บาท)': idx === 0 ? Number(sale.totalAmount || 0) : '',
                        'แต้มที่ได้ในบิล': idx === 0 ? sale.totalPoints || 0 : '',
                    });
                });
            }

            // 3) Point & redemption transactions
            const pointRows = customer.pointTransactions.map((pt) => {
                const isDeduct =
                    pt.type === 'REDEEM' ||
                    pt.type === 'ADJUST_DEDUCT' ||
                    pt.type === 'RESET';
                return {
                    'วัน-เวลา': formatDateTime(pt.createdAt),
                    'ประเภท': pointTxTypeLabel(pt.type),
                    'รายละเอียด / ของรางวัล': pt.description || pt.reference || '-',
                    'แต้ม': isDeduct ? -Math.abs(pt.points) : pt.points,
                };
            });

            // Profile overview sheet
            const overviewAoA: (string | number)[][] = [
                ['สรุปข้อมูลลูกค้า (Customer Summary)'],
                ['ชื่อลูกค้า', customer.name],
                ['เบอร์โทร', customer.phone || '-'],
                ['กลุ่มลูกค้า', customer.customerGroup?.name || '-'],
                ['ที่อยู่', customer.address || '-'],
                ['เลขประจำตัวผู้เสียภาษี', customer.taxId || '-'],
                ['วันที่สมัคร', formatDate(customer.createdAt)],
                ['ช่วงเวลาที่สรุป', periodLabel],
                [],
                ['จำนวนบิลซื้อในช่วงนี้', approvedSales.length],
                ['ยอดซื้อสุทธิรวม (บาท)', totalPurchase],
                ['แต้มสะสมคงเหลือปัจจุบัน', customer.totalPoints],
                ['แต้มที่ได้รับในช่วงนี้ (+)', totalEarned],
                ['แต้มที่ใช้แลกของรางวัลในช่วงนี้ (-)', totalRedeemed],
            ];

            const wb = XLSX.utils.book_new();

            const wsOverview = XLSX.utils.aoa_to_sheet(overviewAoA);
            wsOverview['!cols'] = [{ wch: 32 }, { wch: 36 }];
            XLSX.utils.book_append_sheet(wb, wsOverview, 'ข้อมูลสรุปลูกค้า');

            const wsProd = XLSX.utils.json_to_sheet(
                productSummaryRows.length > 0
                    ? productSummaryRows
                    : [{ 'ข้อมูล': 'ไม่มีรายการซื้อสินค้าในช่วงเวลานี้' }]
            );
            wsProd['!cols'] = [
                { wch: 8 },
                { wch: 14 },
                { wch: 32 },
                { wch: 20 },
                { wch: 16 },
                { wch: 10 },
                { wch: 18 },
            ];
            XLSX.utils.book_append_sheet(wb, wsProd, 'สรุปสินค้าที่ซื้อ');

            const wsBills = XLSX.utils.json_to_sheet(
                billItemRows.length > 0
                    ? billItemRows
                    : [{ 'ข้อมูล': 'ไม่มีบิลซื้อในช่วงเวลานี้' }]
            );
            wsBills['!cols'] = [
                { wch: 14 },
                { wch: 18 },
                { wch: 14 },
                { wch: 30 },
                { wch: 16 },
                { wch: 10 },
                { wch: 10 },
                { wch: 14 },
                { wch: 16 },
                { wch: 16 },
                { wch: 14 },
            ];
            XLSX.utils.book_append_sheet(wb, wsBills, 'ประวัติการซื้อรายบิล');

            const wsPoints = XLSX.utils.json_to_sheet(
                pointRows.length > 0
                    ? pointRows
                    : [{ 'ข้อมูล': 'ไม่มีประวัติแต้มในช่วงเวลานี้' }]
            );
            wsPoints['!cols'] = [{ wch: 20 }, { wch: 24 }, { wch: 36 }, { wch: 14 }];
            XLSX.utils.book_append_sheet(wb, wsPoints, 'ประวัติแต้มและแลกรางวัล');

            const safeName = customer.name.replace(/[\\/:*?"<>|]/g, '_');
            const dateTag =
                dateFrom || dateTo
                    ? `_${dateFrom || 'start'}_${dateTo || 'now'}`
                    : `_${new Date().toISOString().slice(0, 10)}`;
            XLSX.writeFile(wb, `สรุปข้อมูลลูกค้า_${safeName}${dateTag}.xlsx`);
        } finally {
            setExporting(false);
        }
    };

    return (
        <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className="px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 transition-colors"
        >
            {exporting ? '⏳ กำลังส่งออก...' : '📥 Export Excel'}
        </button>
    );
}
