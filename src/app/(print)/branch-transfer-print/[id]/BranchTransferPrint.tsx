'use client';

import { useEffect, useState } from 'react';

interface BranchTransferPrintData {
    id: string;
    transferNumber: string;
    direction: 'OUT' | 'IN';
    branchName: string;
    sourceTransferNo: string | null;
    status: string;
    totalAmount: number;
    notes: string | null;
    createdAt: string;
    cancelledAt: string | null;
    cancelReason: string | null;
    warehouse: { id: string; name: string; location?: string | null };
    createdBy: { name: string };
    cancelledBy: { name: string } | null;
    items: {
        id: string;
        quantity: number;
        unitCost: number;
        totalCost: number;
        lotNo: string | null;
        notes: string | null;
        product: { id: string; name: string; code: string; unit: string };
    }[];
}

interface TemplateData {
    id: string;
    showLogo: boolean;
    logoUrl: string | null;
    headerText: string;
    footerText: string;
}

interface ShopInfoData {
    name: string;
    taxId: string | null;
    address: string | null;
    logoUrl?: string | null;
}

function formatDateTime(d: string) {
    const dt = new Date(d);
    return (
        dt.toLocaleDateString('th-TH', { year: 'numeric', month: '2-digit', day: '2-digit' }) +
        ' ' +
        dt.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
    );
}

function formatMoney(n: number) {
    return '฿' + n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function BranchTransferPrint({
    transfer,
    template,
    shopInfo,
    isAdmin,
}: {
    transfer: BranchTransferPrintData;
    template: TemplateData | null;
    shopInfo: ShopInfoData | null;
    isAdmin: boolean;
}) {
    const [copyMode, setCopyMode] = useState<'both' | 'original' | 'copy'>('both');
    const [showCost, setShowCost] = useState<boolean>(isAdmin);
    const [itemsPerPage, setItemsPerPage] = useState<number>(14);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (params.get('silent') === '1') return;
        const timer = setTimeout(() => window.print(), 400);
        return () => clearTimeout(timer);
    }, []);

    const headerLines = template?.headerText?.split('\n').filter(Boolean) || [];
    const companyName = shopInfo?.name?.trim() || headerLines[0] || 'ร้านค้า';
    const addressLines = shopInfo?.address
        ? shopInfo.address.split('\n').filter(Boolean)
        : headerLines.slice(1);
    const logoUrl = shopInfo?.logoUrl || (template?.showLogo ? template?.logoUrl : null) || null;

    const isOut = transfer.direction === 'OUT';
    const isCancelled = transfer.status === 'CANCELLED';
    const docTitle = isOut ? 'ใบโอนสินค้าไปสาขาอื่น' : 'ใบรับโอนสินค้าจากสาขาอื่น';
    const totalQuantity = Math.round(transfer.items.reduce((s, item) => s + Number(item.quantity || 0), 0) * 10000) / 10000;

    const pages: (typeof transfer.items)[] = [];
    if (transfer.items.length === 0) {
        pages.push([]);
    } else {
        for (let i = 0; i < transfer.items.length; i += itemsPerPage) {
            pages.push(transfer.items.slice(i, i + itemsPerPage));
        }
    }
    const totalPages = pages.length;
    const copyLabels: ('ต้นฉบับ' | 'สำเนา')[] =
        copyMode === 'both' ? ['ต้นฉบับ', 'สำเนา'] : copyMode === 'original' ? ['ต้นฉบับ'] : ['สำเนา'];
    const totalPrintSheets = totalPages * copyLabels.length;

    const handleBackOrClose = () => {
        if (window.opener || window.history.length <= 1) {
            window.close();
        } else {
            window.history.back();
        }
    };

    return (
        <>
            <style jsx global>{`
                @page {
                    size: A4 portrait;
                    margin: 0;
                }
                @media print {
                    html, body {
                        width: 210mm !important;
                        height: auto !important;
                        min-height: 0 !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        background: white !important;
                        -webkit-print-color-adjust: exact;
                        print-color-adjust: exact;
                    }
                    .no-print,
                    nextjs-portal,
                    next-route-announcer,
                    [data-nextjs-toast] {
                        display: none !important;
                    }
                    .bt-print-root {
                        margin: 0 !important;
                        padding: 0 !important;
                    }
                    .bt-page {
                        width: 210mm !important;
                        height: 290mm !important;
                        min-height: 290mm !important;
                        max-height: 290mm !important;
                        margin: 0 !important;
                        padding: 10mm 12mm 8mm 12mm !important;
                        box-shadow: none !important;
                        box-sizing: border-box !important;
                        position: relative !important;
                        display: flex !important;
                        flex-direction: column !important;
                        justify-content: space-between !important;
                        overflow: hidden !important;
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                        page-break-after: auto !important;
                        break-after: auto !important;
                    }
                    .bt-page.bt-page-break {
                        page-break-after: always !important;
                        break-after: page !important;
                    }
                    * {
                        animation: none !important;
                        transition: none !important;
                    }
                }
                @media screen {
                    body {
                        background: #4b5563;
                        margin: 0;
                        padding: 20px 0 60px 0;
                    }
                    .bt-page {
                        width: 210mm;
                        min-height: 297mm;
                        margin: 20px auto;
                        background: #fff;
                        padding: 12mm 14mm;
                        box-sizing: border-box;
                        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4);
                        display: flex;
                        flex-direction: column;
                        justify-content: space-between;
                        position: relative;
                    }
                    .bt-page:first-of-type {
                        margin-top: 76px;
                    }
                }
            `}</style>

            {/* Floating Top Toolbar */}
            <div
                className="no-print"
                style={{
                    position: 'fixed',
                    top: 14,
                    left: 16,
                    right: 16,
                    zIndex: 50,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                    background: 'rgba(255, 255, 255, 0.98)',
                    backdropFilter: 'blur(10px)',
                    padding: '8px 16px',
                    borderRadius: 14,
                    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)',
                    border: '1px solid rgba(229, 231, 235, 0.9)',
                    maxWidth: '1040px',
                    margin: '0 auto',
                }}
            >
                <span style={{ fontSize: 13, fontWeight: 700, color: '#111827' }}>
                    🏢 {docTitle} #{transfer.transferNumber}
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#f3f4f6', padding: '4px 10px', borderRadius: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#4b5563' }}>📄 รายการ/หน้า:</span>
                    <button
                        type="button"
                        onClick={() => setItemsPerPage(p => Math.max(5, p - 1))}
                        style={{ width: 24, height: 24, borderRadius: 5, border: '1px solid #d1d5db', background: '#fff', cursor: 'pointer', fontWeight: 700 }}
                    >
                        -
                    </button>
                    <span style={{ fontSize: 12, fontWeight: 700, minWidth: 22, textAlign: 'center' }}>{itemsPerPage}</span>
                    <button
                        type="button"
                        onClick={() => setItemsPerPage(p => Math.min(25, p + 1))}
                        style={{ width: 24, height: 24, borderRadius: 5, border: '1px solid #d1d5db', background: '#fff', cursor: 'pointer', fontWeight: 700 }}
                    >
                        +
                    </button>
                </div>

                {isAdmin && (
                    <button
                        type="button"
                        onClick={() => setShowCost(v => !v)}
                        style={{
                            padding: '5px 11px',
                            borderRadius: 8,
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: 'pointer',
                            border: showCost ? '1.5px solid #4f46e5' : '1px solid #d1d5db',
                            background: showCost ? '#eef2ff' : '#ffffff',
                            color: showCost ? '#4338ca' : '#4b5563',
                        }}
                    >
                        {showCost ? '💰 แสดงต้นทุนในใบพิมพ์' : '🙈 ซ่อนต้นทุนในใบพิมพ์'}
                    </button>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: '#f3f4f6', padding: '4px 8px', borderRadius: 8 }}>
                    {([
                        { label: 'ต้นฉบับ + สำเนา', value: 'both' as const },
                        { label: 'เฉพาะต้นฉบับ', value: 'original' as const },
                        { label: 'เฉพาะสำเนา', value: 'copy' as const },
                    ]).map(opt => {
                        const active = copyMode === opt.value;
                        return (
                            <button
                                key={opt.value}
                                type="button"
                                onClick={() => setCopyMode(opt.value)}
                                style={{
                                    padding: '3px 9px',
                                    borderRadius: 6,
                                    fontSize: 11,
                                    fontWeight: active ? 700 : 500,
                                    border: active ? '1.5px solid #111827' : '1px solid transparent',
                                    background: active ? '#ffffff' : 'transparent',
                                    color: active ? '#111827' : '#6b7280',
                                    cursor: 'pointer',
                                }}
                            >
                                {opt.label}
                            </button>
                        );
                    })}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                        type="button"
                        onClick={() => window.print()}
                        style={{
                            padding: '7px 18px',
                            background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
                            color: '#fff',
                            border: 'none',
                            borderRadius: 8,
                            fontWeight: 600,
                            fontSize: 12,
                            cursor: 'pointer',
                        }}
                    >
                        🖨️ พิมพ์ ({totalPrintSheets} แผ่น)
                    </button>
                    <button
                        type="button"
                        onClick={handleBackOrClose}
                        style={{
                            padding: '7px 14px',
                            background: '#fff',
                            color: '#4b5563',
                            border: '1px solid #d1d5db',
                            borderRadius: 8,
                            fontWeight: 500,
                            fontSize: 12,
                            cursor: 'pointer',
                        }}
                    >
                        ✕ ปิด
                    </button>
                </div>
            </div>

            <div className="bt-print-root">
                {copyLabels.map((copyLabel, copyIdx) =>
                    pages.map((pageItems, pageIdx) => {
                        const isFirstPage = pageIdx === 0;
                        const isLastPage = pageIdx === totalPages - 1;
                        const isVeryLastSheet = copyIdx === copyLabels.length - 1 && isLastPage;
                        const isOriginal = copyLabel === 'ต้นฉบับ';
                        const startRowNumber = pageIdx * itemsPerPage;

                        const copyBadgeStyle: React.CSSProperties = {
                            display: 'inline-block',
                            padding: '2px 12px',
                            borderRadius: 4,
                            fontSize: 12,
                            fontWeight: 700,
                            border: isOriginal ? '1.5px solid #111827' : '1.5px solid #6b7280',
                            background: isOriginal ? '#111827' : '#f3f4f6',
                            color: isOriginal ? '#ffffff' : '#374151',
                            marginBottom: 4,
                        };

                        return (
                            <div
                                key={`${copyLabel}-page-${pageIdx}`}
                                className={`bt-page${!isVeryLastSheet ? ' bt-page-break' : ''}`}
                                style={{
                                    fontFamily: '"Sarabun", "Inter", sans-serif',
                                    fontSize: 12,
                                    color: '#222',
                                    lineHeight: 1.5,
                                }}
                            >
                                <div style={{ flex: 1 }}>
                                    {isFirstPage ? (
                                        <>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                                                <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flex: 1 }}>
                                                    {logoUrl && (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={logoUrl} alt="logo" style={{ height: 56, maxWidth: 160, objectFit: 'contain' }} />
                                                    )}
                                                    <div>
                                                        <div style={{ fontSize: 17, fontWeight: 700, color: '#111827' }}>{companyName}</div>
                                                        {addressLines.map((line, i) => (
                                                            <div key={i} style={{ fontSize: 11, color: '#555' }}>{line}</div>
                                                        ))}
                                                        {shopInfo?.taxId && (
                                                            <div style={{ fontSize: 11, color: '#6b7280' }}>เลขประจำตัวผู้เสียภาษี: {shopInfo.taxId}</div>
                                                        )}
                                                    </div>
                                                </div>

                                                <div style={{ textAlign: 'right' }}>
                                                    <span style={copyBadgeStyle}>{copyLabel}</span>
                                                    <div style={{ fontSize: 12, color: '#6b7280' }}>
                                                        เลขที่: <strong style={{ color: '#111827' }}>{transfer.transferNumber}</strong>
                                                    </div>
                                                    <div style={{ fontSize: 18, fontWeight: 700, color: '#111827', marginTop: 2 }}>
                                                        {docTitle}
                                                    </div>
                                                    <div style={{ fontSize: 11, fontWeight: 700, color: '#374151', marginTop: 2 }}>
                                                        หน้า {pageIdx + 1}/{totalPages}
                                                    </div>
                                                </div>
                                            </div>

                                            {isCancelled && (
                                                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '8px 12px', marginBottom: 10, fontSize: 11, color: '#991b1b' }}>
                                                    <strong>เอกสารนี้ถูกยกเลิกแล้ว</strong>
                                                    {transfer.cancelledBy?.name ? ` • โดย: ${transfer.cancelledBy.name}` : ''}
                                                    {transfer.cancelReason ? ` • เหตุผล: ${transfer.cancelReason}` : ''}
                                                </div>
                                            )}
                                            {transfer.status === 'PENDING' && (
                                                <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: '8px 12px', marginBottom: 10, fontSize: 11, color: '#92400e' }}>
                                                    <strong>⏳ เอกสารรออนุมัติ</strong> •{' '}
                                                    {isOut
                                                        ? 'สต็อกยังไม่ได้ถูกตัดออกจากคลังจนกว่าผู้ดูแลระบบจะอนุมัติ'
                                                        : 'สต็อกยังไม่ได้ถูกเพิ่มเข้าคลังจนกว่าผู้ดูแลระบบจะอนุมัติ'}
                                                </div>
                                            )}
                                            {transfer.status === 'REJECTED' && (
                                                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '8px 12px', marginBottom: 10, fontSize: 11, color: '#991b1b' }}>
                                                    <strong>เอกสารนี้ถูกปฏิเสธการอนุมัติ</strong>
                                                </div>
                                            )}

                                            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 12, border: '1px solid #d1d5db' }}>
                                                <tbody>
                                                    <tr>
                                                        <td style={{ padding: '6px 12px', borderRight: '1px solid #d1d5db', borderBottom: '1px solid #d1d5db', width: '50%', background: '#f9fafb' }}>
                                                            <div style={{ fontSize: 10, color: '#6b7280' }}>
                                                                {isOut ? 'สาขาต้นทาง / คลังที่ตัดออก' : 'รับจากสาขาต้นทาง'}
                                                            </div>
                                                            <div style={{ fontSize: 14, fontWeight: 700, color: '#111827' }}>
                                                                {isOut ? `${companyName} (${transfer.warehouse.name})` : transfer.branchName}
                                                            </div>
                                                            {!isOut && transfer.sourceTransferNo && (
                                                                <div style={{ fontSize: 10, color: '#4f46e5' }}>อ้างอิงใบโอนต้นทาง: {transfer.sourceTransferNo}</div>
                                                            )}
                                                        </td>
                                                        <td style={{ padding: '6px 12px', borderBottom: '1px solid #d1d5db', width: '50%', background: '#eef2ff' }}>
                                                            <div style={{ fontSize: 10, color: '#3730a3' }}>
                                                                {isOut ? 'โอนไปสาขาปลายทาง' : 'สาขาปลายทาง / คลังที่รับเข้า'}
                                                            </div>
                                                            <div style={{ fontSize: 14, fontWeight: 700, color: '#312e81' }}>
                                                                {isOut ? transfer.branchName : `${companyName} (${transfer.warehouse.name})`}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                    <tr>
                                                        <td style={{ padding: '5px 12px', borderRight: '1px solid #d1d5db', fontSize: 11, color: '#4b5563' }}>
                                                            วัน-เวลาที่ทำรายการ: <strong style={{ color: '#111827' }}>{formatDateTime(transfer.createdAt)}</strong>
                                                        </td>
                                                        <td style={{ padding: '5px 12px', fontSize: 11, color: '#4b5563' }}>
                                                            ผู้ทำรายการ: <strong style={{ color: '#111827' }}>{transfer.createdBy.name}</strong>
                                                        </td>
                                                    </tr>
                                                </tbody>
                                            </table>
                                        </>
                                    ) : (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10, borderBottom: '2px solid #111827', paddingBottom: 6 }}>
                                            <div>
                                                <div style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>{companyName} — {docTitle}</div>
                                                <div style={{ fontSize: 11, color: '#4b5563', marginTop: 2 }}>
                                                    {isOut ? `โอนไปสาขา: ${transfer.branchName}` : `รับจากสาขา: ${transfer.branchName}`} | วันที่: {formatDateTime(transfer.createdAt)}
                                                </div>
                                            </div>
                                            <div style={{ textAlign: 'right' }}>
                                                <span style={copyBadgeStyle}>{copyLabel}</span>
                                                <div style={{ fontSize: 11, color: '#4b5563' }}>
                                                    เลขที่ <strong>{transfer.transferNumber}</strong> • หน้า {pageIdx + 1}/{totalPages}
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Items Table */}
                                    <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 8 }}>
                                        <thead>
                                            <tr style={{ borderTop: '2px solid #111827', borderBottom: '2px solid #111827', background: '#f9fafb' }}>
                                                <th style={{ textAlign: 'center', padding: '6px 8px', fontSize: 11, fontWeight: 700, width: 38 }}>#</th>
                                                <th style={{ textAlign: 'left', padding: '6px 8px', fontSize: 11, fontWeight: 700, width: 90 }}>รหัสสินค้า</th>
                                                <th style={{ textAlign: 'left', padding: '6px 8px', fontSize: 11, fontWeight: 700 }}>รายการสินค้า</th>
                                                <th style={{ textAlign: 'right', padding: '6px 8px', fontSize: 11, fontWeight: 700, width: 80 }}>จำนวน</th>
                                                <th style={{ textAlign: 'center', padding: '6px 8px', fontSize: 11, fontWeight: 700, width: 70 }}>หน่วย</th>
                                                {isAdmin && showCost ? (
                                                    <>
                                                        <th style={{ textAlign: 'right', padding: '6px 8px', fontSize: 11, fontWeight: 700, width: 90 }}>ต้นทุน/หน่วย</th>
                                                        <th style={{ textAlign: 'right', padding: '6px 8px', fontSize: 11, fontWeight: 700, width: 100 }}>ต้นทุนรวม</th>
                                                    </>
                                                ) : (
                                                    <th style={{ textAlign: 'center', padding: '6px 8px', fontSize: 11, fontWeight: 700, width: 80 }}>ตรวจรับ</th>
                                                )}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {pageItems.map((item, idx) => (
                                                <tr key={item.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                                                    <td style={{ padding: '6px 8px', fontSize: 11, textAlign: 'center', color: '#4b5563' }}>
                                                        {startRowNumber + idx + 1}
                                                    </td>
                                                    <td style={{ padding: '6px 8px', fontSize: 11, fontFamily: 'monospace' }}>
                                                        {item.product.code}
                                                    </td>
                                                    <td style={{ padding: '6px 8px', fontSize: 12, fontWeight: 500, textDecoration: isCancelled ? 'line-through' : 'none' }}>
                                                        {item.product.name}
                                                        {item.lotNo ? ` (Lot: ${item.lotNo})` : ''}
                                                    </td>
                                                    <td style={{ padding: '6px 8px', fontSize: 12, fontWeight: 700, textAlign: 'right' }}>
                                                        {Number(item.quantity).toLocaleString('th-TH')}
                                                    </td>
                                                    <td style={{ padding: '6px 8px', fontSize: 11, textAlign: 'center' }}>
                                                        {item.product.unit}
                                                    </td>
                                                    {isAdmin && showCost ? (
                                                        <>
                                                            <td style={{ padding: '6px 8px', fontSize: 11, textAlign: 'right' }}>
                                                                {formatMoney(Number(item.unitCost))}
                                                            </td>
                                                            <td style={{ padding: '6px 8px', fontSize: 11, fontWeight: 700, textAlign: 'right' }}>
                                                                {formatMoney(Number(item.totalCost))}
                                                            </td>
                                                        </>
                                                    ) : (
                                                        <td style={{ padding: '6px 8px', fontSize: 11, textAlign: 'center', color: '#9ca3af' }}>
                                                            ☐
                                                        </td>
                                                    )}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>

                                <div style={{ marginTop: 'auto' }}>
                                    {isLastPage && (
                                        <div>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 12px', background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 6, marginBottom: 8, fontSize: 12 }}>
                                                <span>
                                                    รวมรายการทั้งหมด: <strong>{transfer.items.length} รายการ ({totalQuantity.toLocaleString('th-TH')} หน่วย)</strong>
                                                </span>
                                                {isAdmin && showCost && (
                                                    <span>
                                                        มูลค่าต้นทุนรวมทั้งหมด: <strong style={{ fontSize: 14, color: '#312e81' }}>{formatMoney(Number(transfer.totalAmount))}</strong>
                                                    </span>
                                                )}
                                            </div>

                                            {transfer.notes && (
                                                <div style={{ marginBottom: 10, padding: '6px 12px', background: '#f9fafb', borderRadius: 6, border: '1px solid #e5e7eb' }}>
                                                    <div style={{ fontSize: 10, color: '#6b7280', marginBottom: 1 }}>หมายเหตุ:</div>
                                                    <div style={{ fontSize: 11, color: '#1f2937', whiteSpace: 'pre-wrap' }}>{transfer.notes}</div>
                                                </div>
                                            )}

                                            <div style={{ paddingTop: 10, borderTop: '1px solid #e5e7eb' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 18 }}>
                                                    {[
                                                        'ผู้จ่ายสินค้า (สาขาต้นทาง)',
                                                        'ผู้ขนส่ง / ผู้นำส่ง',
                                                        'ผู้ตรวจรับ (สาขาปลายทาง)',
                                                        'ผู้อนุมัติ',
                                                    ].map(label => (
                                                        <div key={label} style={{ flex: 1, textAlign: 'center' }}>
                                                            <div style={{ fontSize: 11, fontWeight: 600, color: '#374151', marginBottom: 28 }}>{label}</div>
                                                            <div style={{ borderTop: '1px dashed #9ca3af', paddingTop: 3 }}>
                                                                <div style={{ fontSize: 9, color: '#9ca3af' }}>(............................................)</div>
                                                                <div style={{ fontSize: 9, color: '#9ca3af', marginTop: 2 }}>วันที่ ......../......../........</div>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    <div style={{ textAlign: 'center', fontSize: 10, color: '#9ca3af', paddingTop: 6 }}>
                                        - {copyLabel} • {docTitle} #{transfer.transferNumber} • หน้า {pageIdx + 1}/{totalPages} -
                                    </div>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </>
    );
}
