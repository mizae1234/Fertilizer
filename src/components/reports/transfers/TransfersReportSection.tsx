'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { getTransferReport } from '@/app/actions/reports';
import StatusBadge from '@/components/StatusBadge';
import Pagination from '@/components/Pagination';
import LoadingSpinner from '@/components/LoadingSpinner';

interface TransfersReportSectionProps {
    dateFrom: string;
    dateTo: string;
}

export default function TransfersReportSection({ dateFrom, dateTo }: TransfersReportSectionProps) {
    const [mode, setMode] = useState<'branch' | 'warehouse'>('branch');
    const [direction, setDirection] = useState<'' | 'OUT' | 'IN'>('');
    const [status, setStatus] = useState('');
    const [searchInput, setSearchInput] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [report, setReport] = useState<Awaited<ReturnType<typeof getTransferReport>> | null>(null);

    const loadReport = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getTransferReport({
                dateFrom: dateFrom || undefined,
                dateTo: dateTo || undefined,
                mode,
                direction,
                status,
                search,
                page,
            });
            setReport(res);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    }, [dateFrom, dateTo, mode, direction, status, search, page]);

    useEffect(() => {
        loadReport();
    }, [loadReport]);

    const handleExportExcel = async () => {
        setExporting(true);
        try {
            const full = await getTransferReport({
                dateFrom: dateFrom || undefined,
                dateTo: dateTo || undefined,
                mode,
                direction,
                status,
                search,
                exportAll: true,
            });

            const rows: Record<string, string | number>[] = [];

            if (full.mode === 'branch' && full.branchRecords) {
                for (const doc of full.branchRecords) {
                    for (const item of doc.items) {
                        rows.push({
                            'เลขที่เอกสาร': doc.transferNumber,
                            'ประเภท': doc.direction === 'OUT' ? 'โอนออกไปสาขาอื่น' : 'รับโอนเข้าสาขา',
                            'สาขา': doc.branchName,
                            'อ้างอิงใบโอนต้นทาง': doc.sourceTransferNo || '-',
                            'คลังสินค้า': doc.warehouseName,
                            'สถานะ':
                                doc.status === 'CANCELLED'
                                    ? 'ยกเลิกแล้ว'
                                    : doc.status === 'PENDING'
                                      ? 'รออนุมัติ'
                                      : doc.status === 'REJECTED'
                                        ? 'ปฏิเสธ'
                                        : 'อนุมัติแล้ว',
                            'วันที่': formatDateTime(doc.createdAt),
                            'ผู้ทำรายการ': doc.createdByName,
                            'รหัสสินค้า': item.productCode,
                            'ชื่อสินค้า': item.productName,
                            'จำนวน': item.quantity,
                            'หน่วย': item.unit,
                            'ต้นทุน/หน่วย': item.unitCost,
                            'ต้นทุนรวมรายการ': item.totalCost,
                            'หมายเหตุเอกสาร': doc.notes || '',
                        });
                    }
                }
            } else if (full.mode === 'warehouse' && full.warehouseRecords) {
                for (const doc of full.warehouseRecords) {
                    for (const item of doc.items) {
                        rows.push({
                            'เลขที่ใบโอนคลัง': doc.transferNumber,
                            'จากคลัง': doc.fromWarehouseName,
                            'ไปคลัง': doc.toWarehouseName,
                            'สถานะ': doc.status,
                            'วันที่': formatDateTime(doc.createdAt),
                            'ผู้สร้าง': doc.createdByName,
                            'รหัสสินค้า': item.productCode,
                            'ชื่อสินค้า': item.productName,
                            'จำนวน': item.quantity,
                            'หน่วย': item.unit,
                            'หมายเหตุ': doc.notes || '',
                        });
                    }
                }
            }

            const ws = XLSX.utils.json_to_sheet(rows);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, mode === 'branch' ? 'โอนต่างสาขา' : 'โอนระหว่างคลัง');
            XLSX.writeFile(
                wb,
                `รายงานโอนสินค้า_${mode === 'branch' ? 'ต่างสาขา' : 'ระหว่างคลัง'}_${dateFrom || 'all'}_${dateTo || 'all'}.xlsx`
            );
        } finally {
            setExporting(false);
        }
    };

    return (
        <div className="space-y-4">
            {/* Sub-mode & Export Bar */}
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                setMode('branch');
                                setPage(1);
                                setExpandedId(null);
                            }}
                            className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                                mode === 'branch'
                                    ? 'bg-indigo-600 text-white shadow-xs'
                                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                            }`}
                        >
                            🏢 โอนย้ายต่างสาขา (พร้อมต้นทุน)
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setMode('warehouse');
                                setPage(1);
                                setExpandedId(null);
                            }}
                            className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                                mode === 'warehouse'
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                            }`}
                        >
                            🔄 โอนระหว่างคลัง (ในสาขา)
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={handleExportExcel}
                        disabled={exporting || loading}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 text-xs font-semibold disabled:opacity-50"
                    >
                        {exporting ? '⏳ กำลัง Export...' : '📥 Export Excel'}
                    </button>
                </div>

                {/* Filters */}
                <div className="flex flex-wrap items-center gap-2">
                    {mode === 'branch' && (
                        <>
                            {([
                                { v: '' as const, l: 'ทุกประเภท' },
                                { v: 'OUT' as const, l: '📤 โอนออก' },
                                { v: 'IN' as const, l: '📥 รับโอนเข้า' },
                            ]).map(d => (
                                <button
                                    key={d.v}
                                    type="button"
                                    onClick={() => {
                                        setDirection(d.v);
                                        setPage(1);
                                    }}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                                        direction === d.v
                                            ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                                            : 'bg-gray-50 text-gray-600 border border-gray-200 hover:bg-gray-100'
                                    }`}
                                >
                                    {d.l}
                                </button>
                            ))}
                        </>
                    )}

                    <select
                        value={status}
                        onChange={e => {
                            setStatus(e.target.value);
                            setPage(1);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-gray-200 text-xs bg-white outline-none"
                    >
                        <option value="">ทุกสถานะ</option>
                        <option value="PENDING">รออนุมัติ</option>
                        <option value="APPROVED">อนุมัติแล้ว / สำเร็จ</option>
                        <option value="REJECTED">ปฏิเสธ</option>
                        <option value="CANCELLED">ยกเลิกแล้ว</option>
                    </select>

                    <div className="flex items-center gap-1.5 ml-auto">
                        <input
                            type="text"
                            value={searchInput}
                            onChange={e => setSearchInput(e.target.value)}
                            onKeyDown={e => {
                                if (e.key === 'Enter') {
                                    setSearch(searchInput);
                                    setPage(1);
                                }
                            }}
                            placeholder="ค้นหาเลขที่, สาขา/คลัง, สินค้า..."
                            className="px-3 py-1 rounded-lg border border-gray-200 text-xs w-48 sm:w-56 outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button
                            type="button"
                            onClick={() => {
                                setSearch(searchInput);
                                setPage(1);
                            }}
                            className="px-3 py-1 rounded-lg bg-gray-100 text-gray-700 text-xs font-medium hover:bg-gray-200"
                        >
                            ค้นหา
                        </button>
                    </div>
                </div>
            </div>

            {loading ? (
                <LoadingSpinner />
            ) : report?.mode === 'branch' && report.branchSummary && report.branchRecords ? (
                <>
                    {/* Branch Transfer KPI Summary */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="bg-white rounded-xl border border-indigo-100 shadow-sm p-4">
                            <p className="text-xs text-indigo-600 font-medium">
                                📤 ต้นทุนโอนออกต่างสาขา ({report.branchSummary.outCount} ใบ)
                            </p>
                            <p className="text-xl font-bold text-indigo-700 mt-1">
                                -{formatCurrency(report.branchSummary.totalOutCost)}
                            </p>
                            <p className="text-[11px] text-gray-400 mt-0.5">ตัดออกจากมูลค่าสต็อกคลังเมื่ออนุมัติโอนออก (ไม่หักกำไร P&amp;L)</p>
                        </div>
                        <div className="bg-white rounded-xl border border-teal-100 shadow-sm p-4">
                            <p className="text-xs text-teal-600 font-medium">
                                📥 ต้นทุนรับโอนเข้าสาขา ({report.branchSummary.inCount} ใบ)
                            </p>
                            <p className="text-xl font-bold text-teal-700 mt-1">
                                +{formatCurrency(report.branchSummary.totalInCost)}
                            </p>
                            <p className="text-[11px] text-gray-400 mt-0.5">เพิ่มเข้ามูลค่าสต็อกคลังเมื่ออนุมัติรับโอนแล้ว</p>
                        </div>
                        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                            <p className="text-xs text-gray-500 font-medium">📊 ดุลต้นทุนสต็อกโอนย้ายสุทธิ</p>
                            <p
                                className={`text-xl font-bold mt-1 ${
                                    report.branchSummary.netStockCostDelta >= 0 ? 'text-teal-700' : 'text-indigo-700'
                                }`}
                            >
                                {report.branchSummary.netStockCostDelta >= 0 ? '+' : ''}
                                {formatCurrency(report.branchSummary.netStockCostDelta)}
                            </p>
                            <p className="text-[11px] text-gray-400 mt-0.5">ต้นทุนรับโอนเข้า − ต้นทุนโอนออก</p>
                        </div>
                    </div>

                    {/* Branch Transfer Table */}
                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                        {report.branchRecords.length === 0 ? (
                            <p className="text-center py-12 text-sm text-gray-400">ไม่พบรายการโอนย้ายต่างสาขาในช่วงที่เลือก</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="bg-gray-50 border-b border-gray-100 text-gray-500 text-xs">
                                            <th className="py-2.5 px-3 text-left">เลขที่</th>
                                            <th className="py-2.5 px-3 text-left">ประเภท</th>
                                            <th className="py-2.5 px-3 text-left">สาขา</th>
                                            <th className="py-2.5 px-3 text-left">คลัง</th>
                                            <th className="py-2.5 px-3 text-left">สถานะ</th>
                                            <th className="py-2.5 px-3 text-right">จำนวนรวม</th>
                                            <th className="py-2.5 px-3 text-right">มูลค่าต้นทุน</th>
                                            <th className="py-2.5 px-3 text-left">วันที่</th>
                                            <th className="py-2.5 px-3 text-center">ดูสินค้า</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {report.branchRecords.map(r => {
                                            const isVoided = r.status === 'CANCELLED' || r.status === 'REJECTED';
                                            const isOut = r.direction === 'OUT';
                                            const isExpanded = expandedId === r.id;
                                            return (
                                                <React.Fragment key={r.id}>
                                                    <tr className={`hover:bg-gray-50 ${isVoided ? 'opacity-60' : ''}`}>
                                                        <td className="py-2.5 px-3">
                                                            <Link
                                                                href={`/transfers/branch/${r.id}`}
                                                                className="font-medium text-indigo-600 hover:underline"
                                                            >
                                                                {r.transferNumber}
                                                            </Link>
                                                        </td>
                                                        <td className="py-2.5 px-3 whitespace-nowrap">
                                                            <span
                                                                className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                                                                    isOut
                                                                        ? 'bg-indigo-50 text-indigo-700'
                                                                        : 'bg-teal-50 text-teal-700'
                                                                }`}
                                                            >
                                                                {isOut ? '📤 โอนออก' : '📥 รับโอนเข้า'}
                                                            </span>
                                                        </td>
                                                        <td className="py-2.5 px-3 font-medium text-gray-800">{r.branchName}</td>
                                                        <td className="py-2.5 px-3 text-gray-600">{r.warehouseName}</td>
                                                        <td className="py-2.5 px-3">
                                                            <StatusBadge status={r.status} />
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right text-gray-700">
                                                            {r.totalQty.toLocaleString()} ({r.items.length} รายการ)
                                                        </td>
                                                        <td
                                                            className={`py-2.5 px-3 text-right font-semibold ${
                                                                isVoided
                                                                    ? 'line-through text-gray-400'
                                                                    : isOut
                                                                      ? 'text-indigo-700'
                                                                      : 'text-teal-700'
                                                            }`}
                                                        >
                                                            {formatCurrency(r.totalAmount)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-xs text-gray-500 whitespace-nowrap">
                                                            {formatDateTime(r.createdAt)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-center">
                                                            <button
                                                                type="button"
                                                                onClick={() => setExpandedId(isExpanded ? null : r.id)}
                                                                className="px-2 py-1 text-xs text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded border border-indigo-200"
                                                            >
                                                                {isExpanded ? '▲ ย่อ' : '▼ สินค้า'}
                                                            </button>
                                                        </td>
                                                    </tr>
                                                    {isExpanded && (
                                                        <tr className="bg-indigo-50/20">
                                                            <td colSpan={9} className="p-3 pl-8">
                                                                <div className="bg-white rounded-lg border border-indigo-100 p-3">
                                                                    <table className="w-full text-xs">
                                                                        <thead>
                                                                            <tr className="border-b border-gray-100 text-gray-400">
                                                                                <th className="text-left py-1">รหัส</th>
                                                                                <th className="text-left py-1">สินค้า</th>
                                                                                <th className="text-right py-1">จำนวน</th>
                                                                                <th className="text-right py-1">ต้นทุน/หน่วย</th>
                                                                                <th className="text-right py-1">ต้นทุนรวม</th>
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody className="divide-y divide-gray-50">
                                                                            {r.items.map(it => (
                                                                                <tr key={it.id}>
                                                                                    <td className="py-1 font-mono text-gray-400">{it.productCode}</td>
                                                                                    <td className="py-1 font-medium text-gray-700">{it.productName}</td>
                                                                                    <td className="py-1 text-right text-gray-800">
                                                                                        {it.quantity.toLocaleString()} {it.unit}
                                                                                    </td>
                                                                                    <td className="py-1 text-right text-gray-500">
                                                                                        {formatCurrency(it.unitCost)}
                                                                                    </td>
                                                                                    <td className="py-1 text-right font-semibold text-indigo-700">
                                                                                        {formatCurrency(it.totalCost)}
                                                                                    </td>
                                                                                </tr>
                                                                            ))}
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                        {report.totalPages > 1 && (
                            <Pagination page={page} totalPages={report.totalPages} onPageChange={setPage} />
                        )}
                    </div>
                </>
            ) : report?.mode === 'warehouse' && report.warehouseSummary && report.warehouseRecords ? (
                <>
                    {/* Intra-branch Warehouse Transfer Summary */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                            <p className="text-xs text-gray-400">ใบโอนคลังทั้งหมด</p>
                            <p className="text-xl font-bold text-gray-800 mt-1">{report.warehouseSummary.totalDocs}</p>
                        </div>
                        <div className="bg-white rounded-xl border border-emerald-100 shadow-sm p-4">
                            <p className="text-xs text-emerald-600">อนุมัติแล้ว</p>
                            <p className="text-xl font-bold text-emerald-700 mt-1">{report.warehouseSummary.approvedCount}</p>
                        </div>
                        <div className="bg-white rounded-xl border border-amber-100 shadow-sm p-4">
                            <p className="text-xs text-amber-600">รออนุมัติ</p>
                            <p className="text-xl font-bold text-amber-700 mt-1">{report.warehouseSummary.pendingCount}</p>
                        </div>
                        <div className="bg-white rounded-xl border border-rose-100 shadow-sm p-4">
                            <p className="text-xs text-rose-500">ยกเลิกแล้ว</p>
                            <p className="text-xl font-bold text-rose-600 mt-1">{report.warehouseSummary.cancelledCount}</p>
                        </div>
                    </div>

                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                        {report.warehouseRecords.length === 0 ? (
                            <p className="text-center py-12 text-sm text-gray-400">ไม่พบรายการโอนระหว่างคลังในช่วงที่เลือก</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="bg-gray-50 border-b border-gray-100 text-gray-500 text-xs">
                                            <th className="py-2.5 px-3 text-left">เลขที่</th>
                                            <th className="py-2.5 px-3 text-left">จากคลัง</th>
                                            <th className="py-2.5 px-3 text-left">ไปคลัง</th>
                                            <th className="py-2.5 px-3 text-left">สถานะ</th>
                                            <th className="py-2.5 px-3 text-right">จำนวนรวม</th>
                                            <th className="py-2.5 px-3 text-left">ผู้สร้าง</th>
                                            <th className="py-2.5 px-3 text-left">วันที่</th>
                                            <th className="py-2.5 px-3 text-center">ดูสินค้า</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {report.warehouseRecords.map(tf => {
                                            const isExpanded = expandedId === tf.id;
                                            return (
                                                <React.Fragment key={tf.id}>
                                                    <tr className="hover:bg-gray-50">
                                                        <td className="py-2.5 px-3">
                                                            <Link
                                                                href={`/transfers/${tf.id}`}
                                                                className="font-medium text-emerald-600 hover:underline"
                                                            >
                                                                {tf.transferNumber}
                                                            </Link>
                                                        </td>
                                                        <td className="py-2.5 px-3 text-gray-800">{tf.fromWarehouseName}</td>
                                                        <td className="py-2.5 px-3 text-gray-800">{tf.toWarehouseName}</td>
                                                        <td className="py-2.5 px-3">
                                                            <StatusBadge status={tf.status} />
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right text-gray-700">
                                                            {tf.totalQty.toLocaleString()} ({tf.items.length} รายการ)
                                                        </td>
                                                        <td className="py-2.5 px-3 text-gray-600">{tf.createdByName}</td>
                                                        <td className="py-2.5 px-3 text-xs text-gray-500 whitespace-nowrap">
                                                            {formatDateTime(tf.createdAt)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-center">
                                                            <button
                                                                type="button"
                                                                onClick={() => setExpandedId(isExpanded ? null : tf.id)}
                                                                className="px-2 py-1 text-xs text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded border border-emerald-200"
                                                            >
                                                                {isExpanded ? '▲ ย่อ' : '▼ สินค้า'}
                                                            </button>
                                                        </td>
                                                    </tr>
                                                    {isExpanded && (
                                                        <tr className="bg-emerald-50/20">
                                                            <td colSpan={8} className="p-3 pl-8">
                                                                <div className="bg-white rounded-lg border border-emerald-100 p-3">
                                                                    <table className="w-full text-xs">
                                                                        <thead>
                                                                            <tr className="border-b border-gray-100 text-gray-400">
                                                                                <th className="text-left py-1">รหัส</th>
                                                                                <th className="text-left py-1">สินค้า</th>
                                                                                <th className="text-right py-1">จำนวน</th>
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody className="divide-y divide-gray-50">
                                                                            {tf.items.map(it => (
                                                                                <tr key={it.id}>
                                                                                    <td className="py-1 font-mono text-gray-400">{it.productCode}</td>
                                                                                    <td className="py-1 font-medium text-gray-700">{it.productName}</td>
                                                                                    <td className="py-1 text-right text-gray-800">
                                                                                        {it.quantity.toLocaleString()} {it.unit}
                                                                                    </td>
                                                                                </tr>
                                                                            ))}
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                        {report.totalPages > 1 && (
                            <Pagination page={page} totalPages={report.totalPages} onPageChange={setPage} />
                        )}
                    </div>
                </>
            ) : null}
        </div>
    );
}
