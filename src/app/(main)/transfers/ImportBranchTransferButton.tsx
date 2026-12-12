'use client';

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { formatCurrency } from '@/lib/utils';

interface WarehouseOption {
    id: string;
    name: string;
}

interface ImportSummary {
    id: string;
    transferNumber: string;
    sourceTransferNo: string | null;
    sourceBranch: string;
    totalItems: number;
    createdProducts: number;
    updatedProducts: number;
    totalAmount: number;
}

export default function ImportBranchTransferButton({
    warehouses,
    isAdmin,
}: {
    warehouses: WarehouseOption[];
    isAdmin: boolean;
}) {
    const router = useRouter();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '');
    const [sourceBranchName, setSourceBranchName] = useState('');
    const [costMode, setCostMode] = useState<'AVG' | 'LAST' | 'KEEP'>('AVG');
    const [notes, setNotes] = useState('');
    const [error, setError] = useState('');
    const [result, setResult] = useState<ImportSummary | null>(null);

    const resetModal = () => {
        setFile(null);
        setSourceBranchName('');
        setCostMode('AVG');
        setNotes('');
        setError('');
        setResult(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!file) {
            setError('กรุณาเลือกไฟล์ Excel ที่ Export มาจากสาขาต้นทาง');
            return;
        }
        if (!warehouseId) {
            setError('กรุณาเลือกคลังสินค้าปลายทางที่จะรับสินค้าเข้า');
            return;
        }

        setLoading(true);
        setError('');
        try {
            const fd = new FormData();
            fd.append('file', file);
            fd.append('warehouseId', warehouseId);
            if (sourceBranchName.trim()) fd.append('sourceBranchName', sourceBranchName.trim());
            fd.append('costMode', costMode);
            if (notes.trim()) fd.append('notes', notes.trim());

            const res = await fetch('/api/branch-transfers/import', {
                method: 'POST',
                body: fd,
            });
            const json = await res.json();
            if (!res.ok) {
                setError(json.error || 'ไม่สามารถ Import ไฟล์ได้');
                return;
            }
            setResult(json.data);
            router.refresh();
        } catch (err) {
            setError((err as Error).message || 'เกิดข้อผิดพลาดในการอัปโหลดไฟล์');
        } finally {
            setLoading(false);
        }
    };

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    resetModal();
                    if (!warehouseId && warehouses[0]?.id) setWarehouseId(warehouses[0].id);
                    setOpen(true);
                }}
                className="px-4 py-2.5 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 font-medium text-sm hover:bg-indigo-100 transition-colors inline-flex items-center gap-1.5"
            >
                📥 Import รับโอนจากสาขาอื่น
            </button>

            {open && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in">
                    <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-lg max-h-[90vh] overflow-y-auto p-6">
                        <div className="flex items-start justify-between gap-3 mb-4">
                            <div>
                                <h3 className="text-lg font-bold text-gray-800">
                                    📥 Import รับโอนสินค้าจากสาขาอื่น
                                </h3>
                                <p className="text-xs text-gray-500 mt-1">
                                    อัปโหลดไฟล์ Excel ใบโอนสาขา (`BranchTransfer_BT-...xlsx`) ระบบจะเพิ่มสต็อก อัปเดตต้นทุน และสร้างสินค้าใหม่ที่ยังไม่มีให้อัตโนมัติ
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => !loading && setOpen(false)}
                                className="text-gray-400 hover:text-gray-600 text-lg leading-none"
                            >
                                ✕
                            </button>
                        </div>

                        {result ? (
                            <div className="space-y-4">
                                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2">
                                    <p className="text-sm font-bold text-emerald-800">
                                        ✅ รับโอนสินค้าเข้าสาขาเรียบร้อยแล้ว!
                                    </p>
                                    <div className="text-xs text-emerald-700 space-y-1">
                                        <div>
                                            เลขที่เอกสารรับโอน: <strong>{result.transferNumber}</strong>
                                        </div>
                                        <div>
                                            รับจากสาขา: <strong>{result.sourceBranch}</strong>
                                            {result.sourceTransferNo ? ` (อ้างอิง ${result.sourceTransferNo})` : ''}
                                        </div>
                                        <div>
                                            รายการทั้งหมด: <strong>{result.totalItems} รายการ</strong> (บวกสต็อกสินค้าเดิม{' '}
                                            <strong>{result.updatedProducts}</strong> รายการ • สร้างสินค้าใหม่อัตโนมัติ{' '}
                                            <strong>{result.createdProducts}</strong> รายการ)
                                        </div>
                                        {isAdmin && (
                                            <div>
                                                มูลค่าต้นทุนที่รับโอนเข้า: <strong>{formatCurrency(result.totalAmount)}</strong>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="flex justify-end gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setOpen(false)}
                                        className="px-4 py-2 rounded-xl border border-gray-200 text-gray-600 text-sm font-medium hover:bg-gray-50"
                                    >
                                        ปิด
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setOpen(false);
                                            router.push(`/transfers/branch/${result.id}`);
                                        }}
                                        className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-sm font-medium hover:bg-emerald-600"
                                    >
                                        ดูเอกสารรับโอน →
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <form onSubmit={handleSubmit} className="space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                                        1. เลือกไฟล์ Excel ใบโอนสาขา (.xlsx) <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept=".xlsx,.xls,.csv"
                                        onChange={e => setFile(e.target.files?.[0] || null)}
                                        className="w-full text-sm text-gray-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 border border-gray-200 rounded-xl p-1.5"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                                        2. รับสินค้าเข้าคลังใดของสาขานี้ <span className="text-rose-500">*</span>
                                    </label>
                                    <select
                                        value={warehouseId}
                                        onChange={e => setWarehouseId(e.target.value)}
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                                    >
                                        {warehouses.map(w => (
                                            <option key={w.id} value={w.id}>
                                                {w.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                                        3. วิธีอัปเดตต้นทุนสินค้า (สำหรับสินค้าที่มีอยู่แล้วในสาขานี้)
                                    </label>
                                    <select
                                        value={costMode}
                                        onChange={e => setCostMode(e.target.value as 'AVG' | 'LAST' | 'KEEP')}
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                                    >
                                        <option value="AVG">📊 เฉลี่ยถ่วงน้ำหนักร่วมกับสต็อกเดิม (แนะนำ)</option>
                                        <option value="LAST">🕐 ใช้ต้นทุนล่าสุดตามไฟล์โอนรอบนี้</option>
                                        <option value="KEEP">🔒 เพิ่มเฉพาะสต็อก แต่คงต้นทุนต่อหน่วยเดิมของสาขานี้ไว้</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                                        ชื่อสาขาต้นทาง (เว้นว่างไว้เพื่อดึงจากไฟล์อัตโนมัติ)
                                    </label>
                                    <input
                                        type="text"
                                        value={sourceBranchName}
                                        onChange={e => setSourceBranchName(e.target.value)}
                                        placeholder="ดึงจากไฟล์อัตโนมัติ หรือระบุเอง..."
                                        className="w-full px-3.5 py-2 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                                        หมายเหตุเพิ่มเติม
                                    </label>
                                    <input
                                        type="text"
                                        value={notes}
                                        onChange={e => setNotes(e.target.value)}
                                        placeholder="หมายเหตุการรับโอน (ถ้ามี)"
                                        className="w-full px-3.5 py-2 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                </div>

                                {error && (
                                    <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 whitespace-pre-wrap">
                                        ⚠️ {error}
                                    </div>
                                )}

                                <div className="flex justify-end gap-2.5 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setOpen(false)}
                                        disabled={loading}
                                        className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-medium text-sm hover:bg-gray-50 disabled:opacity-50"
                                    >
                                        ยกเลิก
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={loading || !file}
                                        className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 text-white font-medium text-sm hover:from-indigo-600 hover:to-violet-700 shadow-md shadow-indigo-200 disabled:opacity-50"
                                    >
                                        {loading ? '⏳ กำลังนำเข้าข้อมูล...' : '📥 ยืนยัน Import รับโอนเข้าคลัง'}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}
        </>
    );
}
