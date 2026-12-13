'use client';

import { useState } from 'react';
import { useUser } from '@/hooks/useUser';
import { formatCurrency } from '@/lib/utils';
import { computeGrBillTotals } from '@/lib/gr-discount-math';

interface GoodsReceiveData {
    id: string;
    grNumber: string;
    poNumber: string | null;
    status: string;
    receivedDate: string;
    createdAt: string;
    cancelledAt?: string | null;
    cancelReason?: string | null;
    discount?: number | string;
    discountPercent?: number | string | null;
    vatRate?: number | string;
    vatAmount?: number | string;
    totalAmount: number | string;
    notes: string | null;
    vendor: { name: string; phone: string | null; lineId: string | null };
    createdBy: { name: string };
    cancelledBy?: { name: string } | null;
    items: {
        id: string;
        quantity: number;
        unitCost: number | string;
        itemDiscount?: number | string;
        itemDiscountPercent?: number | string | null;
        totalCost: number | string;
        lotNo: string | null;
        mfgDate?: string | null;
        expDate?: string | null;
        product: { name: string; code: string; unit: string };
        warehouse: { name: string };
    }[];
}

export default function PrintGoodsReceiveButton({ id }: { id: string }) {
    const [loading, setLoading] = useState(false);
    const user = useUser();

    const handlePrint = async () => {
        setLoading(true);
        try {
            // Fetch data + shop info + template (for logo fallback)
            const [res, shopRes, tmplRes] = await Promise.all([
                fetch(`/api/goods-receive/${id}`),
                fetch('/api/shop-info').catch(() => null),
                fetch('/api/receipt-template').catch(() => null),
            ]);
            const data: GoodsReceiveData = await res.json();
            const shopInfo = shopRes ? await shopRes.json().catch(() => null) : null;
            const templates = tmplRes ? await tmplRes.json().catch(() => []) : [];
            const template = Array.isArray(templates) ? templates.find((t: any) => t.isDefault) || templates[0] : null;
            const logoUrl = shopInfo?.logoUrl || template?.logoUrl || null;

            // Dynamic import
            const { default: jsPDF } = await import('jspdf');
            const html2canvas = (await import('html2canvas-pro')).default;

            const receivedDate = new Date(data.receivedDate);
            const dateStr = receivedDate.toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });

            const isStaff = user?.role === 'STAFF';
            const billTotals = computeGrBillTotals(data.items, data.discount, data.discountPercent, data.vatRate);
            const hasAnyItemDiscount = billTotals.itemDiscountTotal > 0;

            // Build HTML content
            const html = `
<div id="pdf-content" style="width:700px;padding:30px;font-family:'Sarabun',sans-serif;font-size:13px;color:#222;background:#fff;">
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        table { border-collapse: collapse; width: 100%; }
        th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; font-size: 12px; }
        th { background: #f9fafb; color: #6b7280; font-weight: 600; text-align: left; font-size: 11px; border-bottom: 1px solid #e5e7eb; border-top: none; border-left: none; border-right: none; }
        .right { text-align: right; }
        .center { text-align: center; }
        .bold { font-weight: 700; }
        td { border: none; border-bottom: 1px solid #f3f4f6; }
    </style>

    ${logoUrl ? `<div style="text-align:center;margin-bottom:8px;"><img src="${logoUrl}" style="max-height:60px;max-width:200px;object-fit:contain;display:block;margin:0 auto;" /></div>` : ''}
    ${shopInfo?.name ? `<div style="text-align:center;font-size:14px;font-weight:700;margin-bottom:2px;">${shopInfo.name}</div>` : ''}
    ${shopInfo?.address ? `<div style="text-align:center;font-size:10px;color:#666;margin-bottom:6px;">${shopInfo.address}</div>` : ''}
    <h1 style="text-align:center;font-size:18px;margin-bottom:8px;font-weight:700;border-top:1px solid #e5e7eb;padding-top:8px;">
        ใบรับสินค้า (Goods Receive)
        ${data.status === 'CANCELLED' ? `<span style="display:inline-block;margin-left:8px;padding:2px 8px;border-radius:4px;background:#fee2e2;color:#b91c1c;font-size:12px;vertical-align:middle;">ยกเลิกแล้ว</span>` : ''}
    </h1>

    ${data.status === 'CANCELLED' ? `
    <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:4px;padding:8px 12px;margin-bottom:12px;font-size:11px;color:#991b1b;">
        <strong>เอกสารนี้ถูกยกเลิกและหักสต็อกคืนแล้ว</strong>
        ${data.cancelledBy?.name ? ` • โดย: ${data.cancelledBy.name}` : ''}
        ${data.cancelledAt ? ` • เมื่อ: ${new Date(data.cancelledAt).toLocaleString('th-TH')}` : ''}
        ${data.cancelReason ? `<div style="margin-top:3px;"><strong>เหตุผล:</strong> ${data.cancelReason}</div>` : ''}
    </div>
    ` : ''}

    <div style="display:flex;justify-content:space-between;margin-bottom:10px;">
        <div style="font-size:12px;">
            <div><strong>ผู้ส่งสินค้า:</strong> ${data.vendor.name}</div>
            ${data.vendor.phone ? `<div><strong>เบอร์โทร:</strong> ${data.vendor.phone}</div>` : ''}
        </div>
        <div style="text-align:right;font-size:12px;">
            <div>เลขที่เอกสาร: <strong>${data.grNumber}</strong></div>
            ${data.poNumber ? `<div>เลขที่ PO: <strong>${data.poNumber}</strong></div>` : ''}
            <div>วันที่รับสินค้า: ${dateStr}</div>
        </div>
    </div>

    <div style="background:#f8f9fa;border:1px solid #ddd;border-radius:4px;padding:10px 14px;margin-bottom:14px;font-size:12px;">
        <div><strong>ผู้บันทึก:</strong> ${data.createdBy.name}</div>
        ${data.notes ? `<div style="margin-top:4px;"><strong>หมายเหตุ:</strong> ${data.notes}</div>` : ''}
    </div>

    <table>
        <thead>
            <tr>
                <th style="width:30px;">#</th>
                <th style="width:85px;">รหัส</th>
                <th>ชื่อสินค้า</th>
                <th style="width:75px;">คลัง</th>
                <th style="width:85px;">Lot / หมดอายุ</th>
                <th style="width:75px;" class="center">จำนวน</th>
                ${!isStaff ? `<th style="width:80px;" class="right">ต้นทุน/หน่วย</th>` : ''}
                ${!isStaff && hasAnyItemDiscount ? `<th style="width:80px;" class="right">ส่วนลด</th>` : ''}
                ${!isStaff ? `<th style="width:90px;" class="right">รวม</th>` : ''}
            </tr>
        </thead>
        <tbody>
            ${data.items.map((item, idx) => {
                const lineCalc = billTotals.lines[idx];
                const itemDiscStr = lineCalc.itemDiscount > 0
                    ? `-${formatCurrency(lineCalc.itemDiscount)}${lineCalc.itemDiscountPercent ? `<div style="font-size:10px;color:#d97706;">(${lineCalc.itemDiscountPercent}%)</div>` : ''}`
                    : '-';
                return `
            <tr>
                <td class="center">${idx + 1}</td>
                <td>${item.product.code}</td>
                <td>${item.product.name}</td>
                <td>${item.warehouse.name}</td>
                <td>
                    ${item.lotNo ? `<div>${item.lotNo}</div>` : ''}
                    ${item.expDate ? `<div style="font-size:10px;color:#666;">EXP: ${new Date(item.expDate).toLocaleDateString('th-TH')}</div>` : ''}
                    ${!item.lotNo && !item.expDate ? '-' : ''}
                </td>
                <td class="center">${item.quantity} ${item.product.unit}</td>
                ${!isStaff ? `<td class="right">${formatCurrency(Number(item.unitCost))}</td>` : ''}
                ${!isStaff && hasAnyItemDiscount ? `<td class="right" style="color:#d97706;">${itemDiscStr}</td>` : ''}
                ${!isStaff ? `<td class="right font-semibold">${formatCurrency(lineCalc.lineAfterItemDiscount)}</td>` : ''}
            </tr>`;
            }).join('')}
        </tbody>
    </table>

    ${!isStaff ? (() => {
        return `
    <div style="margin-top:14px;display:flex;justify-content:flex-end;">
        <div style="width:270px;font-size:13px;border-top:1.5px solid #333;padding-top:8px;">
            ${billTotals.totalDiscount > 0 ? `
            <div style="display:flex;justify-content:space-between;font-size:12px;color:#4b5563;margin-bottom:3px;">
                <span>ยอดรวมก่อนส่วนลด:</span>
                <span>${formatCurrency(billTotals.grossSubtotal)}</span>
            </div>
            ${billTotals.itemDiscountTotal > 0 ? `
            <div style="display:flex;justify-content:space-between;font-size:12px;color:#d97706;margin-bottom:3px;">
                <span>ส่วนลดรายสินค้ารวม:</span>
                <span>-${formatCurrency(billTotals.itemDiscountTotal)}</span>
            </div>
            ` : ''}
            ${billTotals.discount > 0 ? `
            <div style="display:flex;justify-content:space-between;font-size:12px;color:#dc2626;margin-bottom:4px;">
                <span>ส่วนลดท้ายบิล${billTotals.discountPercent ? ` (${billTotals.discountPercent}%)` : ''}:</span>
                <span>-${formatCurrency(billTotals.discount)}</span>
            </div>
            ` : ''}
            ` : ''}
            ${billTotals.vatAmount > 0 ? `
            <div style="display:flex;justify-content:space-between;font-size:12px;color:#4b5563;margin-bottom:3px;">
                <span>มูลค่าหลังส่วนลด (ก่อน VAT):</span>
                <span>${formatCurrency(billTotals.netBeforeVat)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:12px;color:#4f46e5;margin-bottom:4px;">
                <span>ภาษีมูลค่าเพิ่ม (VAT ${billTotals.vatRate}%):</span>
                <span>+${formatCurrency(billTotals.vatAmount)}</span>
            </div>
            ` : ''}
            <div style="display:flex;justify-content:space-between;font-weight:700;">
                <span>${billTotals.vatAmount > 0 ? 'ยอดสุทธิรวม VAT:' : billTotals.totalDiscount > 0 ? 'มูลค่าสุทธิ:' : 'มูลค่ารวม:'}</span>
                <span style="color:#059669;">${formatCurrency(Number(data.totalAmount))}</span>
            </div>
        </div>
    </div>
    `;
    })() : ''}

    <table style="width:100%;table-layout:fixed;border-collapse:collapse;margin-top:52px;border:none;">
        <tbody>
            <tr>
                <td style="border:none;padding:0 36px;text-align:center;height:48px;vertical-align:bottom;">
                    <div style="border-bottom:1px dashed #6b7280;margin:0 8px;"></div>
                </td>
                <td style="border:none;padding:0 36px;text-align:center;height:48px;vertical-align:bottom;">
                    <div style="border-bottom:1px dashed #6b7280;margin:0 8px;"></div>
                </td>
            </tr>
            <tr>
                <td style="border:none;padding:7px 12px 2px;text-align:center;font-size:11px;color:#111827;">
                    (................................................)
                </td>
                <td style="border:none;padding:7px 12px 2px;text-align:center;font-size:11px;color:#111827;">
                    (................................................)
                </td>
            </tr>
            <tr>
                <td style="border:none;padding:2px 12px;text-align:center;font-size:11px;font-weight:700;color:#374151;">ผู้ตรวจสอบ/รับสินค้า</td>
                <td style="border:none;padding:2px 12px;text-align:center;font-size:11px;font-weight:700;color:#374151;">ผู้อนุมัติ</td>
            </tr>
            <tr>
                <td style="border:none;padding:4px 12px 0;text-align:center;font-size:10px;color:#6b7280;">วันที่ ......../......../........</td>
                <td style="border:none;padding:4px 12px 0;text-align:center;font-size:10px;color:#6b7280;">วันที่ ......../......../........</td>
            </tr>
        </tbody>
    </table>
</div>`;

            // Create a temporary container
            const container = document.createElement('div');
            container.innerHTML = html;
            container.style.position = 'absolute';
            container.style.left = '-9999px';
            container.style.top = '0';
            document.body.appendChild(container);

            // Wait for font to load
            await document.fonts.ready;
            await new Promise(r => setTimeout(r, 300));

            const element = container.querySelector('#pdf-content') as HTMLElement;

            // Render to canvas
            const canvas = await html2canvas(element, {
                scale: 2,
                useCORS: true,
                logging: false,
                backgroundColor: '#ffffff',
            });

            // Create PDF
            const imgWidth = 210; // A4 width in mm
            const imgHeight = (canvas.height * imgWidth) / canvas.width;
            const doc = new jsPDF('p', 'mm', 'a4');

            // Scale to fit page height if too tall
            const pageHeight = 297;
            if (imgHeight > pageHeight - 10) {
                const scale = (pageHeight - 10) / imgHeight;
                const scaledWidth = imgWidth * scale;
                const scaledHeight = imgHeight * scale;
                const xOffset = (imgWidth - scaledWidth) / 2;
                doc.addImage(canvas.toDataURL('image/png'), 'PNG', xOffset, 5, scaledWidth, scaledHeight);
            } else {
                doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 5, imgWidth, imgHeight);
            }

            // Cleanup
            document.body.removeChild(container);

            // Save
            doc.save(`${data.grNumber}.pdf`);
        } catch (err) {
            console.error('PDF generation failed:', err);
        }
        setLoading(false);
    };

    return (
        <button onClick={handlePrint} disabled={loading}
            className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-500 to-indigo-500 text-white text-sm font-medium hover:from-blue-600 hover:to-indigo-600 shadow-md disabled:opacity-50 transition-all">
            {loading ? '⏳ กำลังสร้าง PDF...' : '🖨️ พิมพ์ PDF'}
        </button>
    );
}
