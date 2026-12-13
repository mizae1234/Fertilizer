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

            if (full.mode === 'branch' && full.branchItems) {
                for (const row of full.branchItems) {
                    rows.push({
                        'เลขที่เอกสาร': row.transferNumber,
                        'ประเภท': row.direction === 'OUT' ? 'โอนออกไปสาขาอื่น' : 'รับโอนเข้าสาขา',
                        'สาขา': row.branchName,
                        'อ้างอิงใบโอนต้นทาง': row.sourceTransferNo || '-',
                        'คลังสินค้า': row.warehouseName,
                        'สถานะ':
                            row.status === 'CANCELLED'
                                ? 'ยกเลิกแล้ว'
                                : row.status === 'PENDING'
                                  ? 'รออนุมัติ'
                                  : row.status === 'REJECTED'
                                    ? 'ปฏิเสธ'
                                    : 'อนุมัติแล้ว',
                        'วันที่': formatDateTime(row.createdAt),
                        'ผู้ทำรายการ': row.createdByName,
                        'รหัสสินค้า': row.productCode,
                        'ชื่อสินค้า': row.productName,
                        'จำนวน': row.quantity,
                        'หน่วย': row.unit,
                        'ต้นทุน/หน่วย': row.unitCost,
                        'ต้นทุนรวมรายการ': row.totalCost,
                        'หมายเหตุเอกสาร': row.notes || '',
                    });
                }
            } else if (full.mode === 'warehouse' && full.warehouseItems) {
                for (const row of full.warehouseItems) {
                    rows.push({
                        'เลขที่ใบโอนคลัง': row.transferNumber,
                        'จากคลัง': row.fromWarehouseName,
                        'ไปคลัง': row.toWarehouseName,
                        'สถานะ': row.status,
                        'วันที่': formatDateTime(row.createdAt),
                        'ผู้สร้าง': row.createdByName,
                        'รหัสสินค้า': row.productCode,
                        'ชื่อสินค้า': row.productName,
                        'จำนวน': row.quantity,
                        'หน่วย': row.unit,
                        'หมายเหตุ': row.notes || '',
                    });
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
            ) : report?.mode === 'branch' && report.branchSummary && report.branchItems ? (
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

                    {/* Flat Item-Level Branch Transfer Table */}
                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                        {report.branchItems.length === 0 ? (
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
                                            <th className="py-2.5 px-3 text-left">รหัส</th>
                                            <th className="py-2.5 px-3 text-left">สินค้า</th>
                                            <th className="py-2.5 px-3 text-right">จำนวน</th>
                                            <th className="py-2.5 px-3 text-right">ต้นทุน/หน่วย</th>
                                            <th className="py-2.5 px-3 text-right">ต้นทุนรวม</th>
                                            <th className="py-2.5 px-3 text-left">วันที่</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {report.branchItems.map(row => {
                                            const isVoided = row.status === 'CANCELLED' || row.status === 'REJECTED';
                                            const isOut = row.direction === 'OUT';
                                            return (
                                                <tr key={row.itemId} className={`hover:bg-gray-50 ${isVoided ? 'opacity-60' : ''}`}>
                                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                                        <Link
                                                            href={`/transfers/branch/${row.transferId}`}
                                                            className={`font-medium hover:underline ${
                                                                isVoided ? 'line-through text-gray-400' : 'text-indigo-600'
                                                            }`}
                                                        >
                                                            {row.transferNumber}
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
                                                    <td className="py-2.5 px-3 font-medium text-gray-800">{row.branchName}</td>
                                                    <td className="py-2.5 px-3 text-gray-600 whitespace-nowrap">{row.warehouseName}</td>
                                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                                        <StatusBadge status={row.status} />
                                                    </td>
                                                    <td className="py-2.5 px-3 font-mono text-xs text-gray-400 whitespace-nowrap">
                                                        {row.productCode}
                                                    </td>
                                                    <td className="py-2.5 px-3 font-medium text-gray-800">
                                                        {row.productName}
                                                        {row.lotNo && (
                                                            <span className="ml-1.5 text-[11px] text-gray-400">
                                                                (Lot: {row.lotNo})
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right font-medium text-gray-800 whitespace-nowrap tabular-nums">
                                                        {row.quantity.toLocaleString()} {row.unit}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right text-gray-600 whitespace-nowrap tabular-nums">
                                                        {formatCurrency(row.unitCost)}
                                                    </td>
                                                    <td
                                                        className={`py-2.5 px-3 text-right font-semibold whitespace-nowrap tabular-nums ${
                                                            isVoided
                                                                ? 'line-through text-gray-400'
                                                                : isOut
                                                                  ? 'text-indigo-700'
                                                                  : 'text-teal-700'
                                                        }`}
                                                    >
                                                        {formatCurrency(row.totalCost)}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-xs text-gray-500 whitespace-nowrap">
                                                        {formatDateTime(row.createdAt)}
                                                    </td>
                                                </tr>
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
            ) : report?.mode === 'warehouse' && report.warehouseSummary && report.warehouseItems ? (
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
                        {report.warehouseItems.length === 0 ? (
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
                                            <th className="py-2.5 px-3 text-left">รหัส</th>
                                            <th className="py-2.5 px-3 text-left">สินค้า</th>
                                            <th className="py-2.5 px-3 text-right">จำนวน</th>
                                            <th className="py-2.5 px-3 text-left">ผู้สร้าง</th>
                                            <th className="py-2.5 px-3 text-left">วันที่</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {report.warehouseItems.map(row => {
                                            const isVoided = row.status === 'CANCELLED' || row.status === 'REJECTED';
                                            return (
                                                <tr key={row.itemId} className={`hover:bg-gray-50 ${isVoided ? 'opacity-60' : ''}`}>
                                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                                        <Link
                                                            href={`/transfers/${row.transferId}`}
                                                            className={`font-medium hover:underline ${
                                                                isVoided ? 'line-through text-gray-400' : 'text-emerald-600'
                                                            }`}
                                                        >
                                                            {row.transferNumber}
                                                        </Link>
                                                    </td>
                                                    <td className="py-2.5 px-3 text-gray-800 whitespace-nowrap">{row.fromWarehouseName}</td>
                                                    <td className="py-2.5 px-3 text-gray-800 whitespace-nowrap">{row.toWarehouseName}</td>
                                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                                        <StatusBadge status={row.status} />
                                                    </td>
                                                    <td className="py-2.5 px-3 font-mono text-xs text-gray-400 whitespace-nowrap">
                                                        {row.productCode}
                                                    </td>
                                                    <td className="py-2.5 px-3 font-medium text-gray-800">{row.productName}</td>
                                                    <td className="py-2.5 px-3 text-right font-medium text-gray-800 whitespace-nowrap tabular-nums">
                                                        {row.quantity.toLocaleString()} {row.unit}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-gray-600 whitespace-nowrap">{row.createdByName}</td>
                                                    <td className="py-2.5 px-3 text-xs text-gray-500 whitespace-nowrap">
                                                        {formatDateTime(row.createdAt)}
                                                    </td>
                                                </tr>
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
