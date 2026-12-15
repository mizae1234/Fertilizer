'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createIncomingBranchTransfer } from '@/app/actions/branch-transfers';
import BranchProductPicker, {
    type BranchPickerProduct,
} from '@/components/transfers/BranchProductPicker';
import AlertModal from '@/components/AlertModal';
import { formatCurrency, roundQty } from '@/lib/utils';
import { useUser } from '@/hooks/useUser';

interface WarehouseOption {
    id: string;
    name: string;
    isMain?: boolean;
}

interface IncomingLineItem {
    productId: string;
    warehouseId: string;
    quantity: number;
    unitCost: number;
    lotNo: string;
    notes: string;
}

export default function ReceiveIncomingBranchTransferPage() {
    const router = useRouter();
    const user = useUser();
    const isAdmin = user?.role === 'ADMIN';

    const [loading, setLoading] = useState(false);
    const [products, setProducts] = useState<BranchPickerProduct[]>([]);
    const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);

    const [branchName, setBranchName] = useState('');
    const [sourceTransferNo, setSourceTransferNo] = useState('');
    const [defaultWarehouseId, setDefaultWarehouseId] = useState('');
    const [notes, setNotes] = useState('');
    const [items, setItems] = useState<IncomingLineItem[]>([]);

    const [alertModal, setAlertModal] = useState<{
        open: boolean;
        message: string;
        type: 'success' | 'error' | 'warning' | 'info';
        title?: string;
    }>({ open: false, message: '', type: 'info' });

    const showAlert = useCallback(
        (
            message: string,
            type: 'success' | 'error' | 'warning' | 'info' = 'warning',
            title?: string
        ) => {
            setAlertModal({ open: true, message, type, title });
        },
        []
    );

    useEffect(() => {
        Promise.all([
            fetch('/api/products').then((r) => r.json()),
            fetch('/api/warehouses').then((r) => r.json()),
        ]).then(([p, w]) => {
            const prodList = Array.isArray(p) ? p : [];
            const whList = Array.isArray(w) ? w : [];
            setProducts(prodList);
            setWarehouses(whList);
            if (whList.length > 0) {
                const mainWh = (whList.find((wh: WarehouseOption) => wh.isMain) || whList[0]).id;
                setDefaultWarehouseId(mainWh);
                setItems([
                    {
                        productId: '',
                        warehouseId: mainWh,
                        quantity: 1,
                        unitCost: 0,
                        lotNo: '',
                        notes: '',
                    },
                ]);
            }
        });
    }, []);

    const addItem = () => {
        setItems((prev) => [
            ...prev,
            {
                productId: '',
                warehouseId: defaultWarehouseId,
                quantity: 1,
                unitCost: 0,
                lotNo: '',
                notes: '',
            },
        ]);
    };

    const removeItem = (idx: number) => {
        setItems((prev) => prev.filter((_, i) => i !== idx));
    };

    const updateItem = (
        idx: number,
        field: keyof IncomingLineItem,
        value: string | number
    ) => {
        setItems((prev) =>
            prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it))
        );
    };

    const handleProductSelect = (
        idx: number,
        productId: string,
        product: BranchPickerProduct
    ) => {
        setItems((prev) =>
            prev.map((it, i) =>
                i === idx
                    ? {
                          ...it,
                          productId,
                          unitCost: Math.round((Number(product.cost) || 0) * 100) / 100,
                      }
                    : it
            )
        );
    };

    const totalCost = Math.round(
        items.reduce((sum, it) => sum + roundQty(it.quantity || 0) * (Number(it.unitCost) || 0), 0) *
            100
    ) / 100;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!branchName.trim()) {
            showAlert('กรุณาระบุชื่อสาขาต้นทางที่โอนสินค้ามา', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }
        if (!defaultWarehouseId) {
            showAlert('กรุณาเลือกคลังรับสินค้าหลัก', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }
        const validItems = items.filter(
            (i) => i.productId && i.warehouseId && roundQty(i.quantity) > 0
        );
        if (validItems.length === 0) {
            showAlert('กรุณาเลือกสินค้าและระบุจำนวนมากกว่า 0 อย่างน้อย 1 รายการ', 'warning', 'ข้อมูลไม่ครบ');
            return;
        }

        setLoading(true);
        try {
            const res = await createIncomingBranchTransfer({
                branchName: branchName.trim(),
                sourceTransferNo: sourceTransferNo.trim() || undefined,
                warehouseId: defaultWarehouseId,
                notes: notes.trim() || undefined,
                items: validItems.map((i) => ({
                    productId: i.productId,
                    warehouseId: i.warehouseId,
                    quantity: i.quantity,
                    ...(isAdmin ? { unitCost: i.unitCost } : {}),
                    lotNo: i.lotNo.trim() || undefined,
                    notes: i.notes.trim() || undefined,
                })),
            });
            router.push(`/transfers/branch/${res.id}`);
        } catch (error) {
            showAlert(
                (error as Error).message || 'ไม่สามารถบันทึกใบรับโอนสาขาได้',
                'error',
                'เกิดข้อผิดพลาด'
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="animate-fade-in max-w-6xl mx-auto">
            <Link
                href="/transfers?tab=branch"
                className="text-sm text-gray-500 hover:text-gray-700 mb-3 inline-flex items-center gap-1"
            >
                ← กลับรายการโอนย้ายต่างสาขา
            </Link>

            <div className="mb-6">
                <h1 className="text-xl sm:text-2xl font-bold text-gray-800">
                    📥 บันทึกรับโอนสินค้าจากสาขาอื่น
                </h1>
                <p className="text-xs sm:text-sm text-gray-500 mt-1">
                    เลือกจับคู่สินค้าจากฐานข้อมูลของสาขานี้ได้โดยตรง (แม้รหัสสินค้าแต่ละสาขาไม่ตรงกัน) โดยเอกสารจะอยู่ในสถานะ{' '}
                    <strong className="text-amber-600">รออนุมัติ</strong> เพื่อให้ผู้ดูแลระบบ (ADMIN) ตรวจสอบและกดอนุมัติเข้าสต็อกเหมือนใบรับสินค้า (GR)
                </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-6">
                {/* Document Header */}
                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 relative z-20">
                    <h2 className="text-sm font-semibold text-gray-700 mb-3 sm:mb-4">
                        ข้อมูลการรับโอนสินค้า
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">
                                รับโอนจากสาขาต้นทาง <span className="text-rose-500">*</span>
                            </label>
                            <input
                                type="text"
                                value={branchName}
                                onChange={(e) => setBranchName(e.target.value)}
                                placeholder="เช่น สาขาหล่มเก่า, สาขาบึงสามพัน..."
                                className="w-full px-3 sm:px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none text-sm"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">
                                📦 คลังรับสินค้าหลัก (สาขานี้) <span className="text-rose-500">*</span>
                            </label>
                            <select
                                value={defaultWarehouseId}
                                onChange={(e) => {
                                    const prevDefault = defaultWarehouseId;
                                    const nextWh = e.target.value;
                                    setDefaultWarehouseId(nextWh);
                                    setItems((curr) =>
                                        curr.map((it) =>
                                            !it.warehouseId || it.warehouseId === prevDefault
                                                ? { ...it, warehouseId: nextWh }
                                                : it
                                        )
                                    );
                                }}
                                className="w-full px-3 sm:px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none text-sm bg-white font-medium"
                                required
                            >
                                <option value="">-- เลือกคลัง --</option>
                                {warehouses.map((w) => (
                                    <option key={w.id} value={w.id}>
                                        {w.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mt-3 sm:mt-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">
                                เลขที่ใบโอนต้นทาง (อ้างอิง)
                            </label>
                            <input
                                type="text"
                                value={sourceTransferNo}
                                onChange={(e) => setSourceTransferNo(e.target.value)}
                                placeholder="เช่น BT-2026-00000001 (ถ้ามี)"
                                className="w-full px-3 sm:px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1.5">
                                หมายเหตุ
                            </label>
                            <input
                                type="text"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="ทะเบียนรถขนส่ง, ผู้ส่งของ ฯลฯ"
                                className="w-full px-3 sm:px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none text-sm"
                            />
                        </div>
                    </div>
                </div>

                {/* Items List */}
                <div className="bg-white rounded-xl shadow-md border border-gray-100 p-4 sm:p-6 relative z-10">
                    <div className="flex items-center justify-between mb-3 sm:mb-4">
                        <div>
                            <h2 className="text-sm font-semibold text-gray-700">รายการสินค้าที่รับโอน</h2>
                            {items.length > 0 && (
                                <p className="text-xs text-gray-400 mt-0.5">{items.length} รายการ</p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={addItem}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-teal-50 text-teal-700 hover:bg-teal-100 transition-colors"
                        >
                            + เพิ่มรายการ
                        </button>
                    </div>

                    {items.length === 0 ? (
                        <div className="text-center py-10 border-2 border-dashed border-gray-200 rounded-xl">
                            <p className="text-3xl mb-2">📦</p>
                            <p className="text-sm text-gray-400 mb-3">ยังไม่มีรายการสินค้า</p>
                            <button
                                type="button"
                                onClick={addItem}
                                className="px-4 py-2 rounded-xl text-sm font-medium bg-teal-600 text-white hover:bg-teal-700 transition-colors shadow-md shadow-teal-200"
                            >
                                + เพิ่มรายการสินค้า
                            </button>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {items.map((item, idx) => {
                                const isCustomWarehouse = item.warehouseId !== defaultWarehouseId;
                                const lineCost =
                                    Math.round(
                                        roundQty(item.quantity || 0) * (Number(item.unitCost) || 0) * 100
                                    ) / 100;

                                return (
                                    <div key={idx} className="p-3 sm:p-4 bg-gray-50 rounded-xl space-y-2.5">
                                        {/* Desktop Row */}
                                        <div className="hidden sm:block space-y-2">
                                            <div className="flex items-end gap-3">
                                                <div className="flex-1 min-w-0">
                                                    <label className="block text-xs text-gray-500 mb-1">
                                                        สินค้า (ค้นหาจากรายการสินค้าของสาขานี้)
                                                    </label>
                                                    <BranchProductPicker
                                                        products={products}
                                                        value={item.productId}
                                                        onChange={(pid, prod) =>
                                                            handleProductSelect(idx, pid, prod)
                                                        }
                                                    />
                                                </div>
                                                <div className="w-28 lg:w-32 shrink-0">
                                                    <label className="block text-xs text-gray-500 mb-1">
                                                        จำนวน
                                                    </label>
                                                    <input
                                                        type="number"
                                                        value={item.quantity}
                                                        onChange={(e) =>
                                                            updateItem(
                                                                idx,
                                                                'quantity',
                                                                parseFloat(e.target.value) || 0
                                                            )
                                                        }
                                                        onFocus={(e) => e.target.select()}
                                                        className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm text-right tabular-nums bg-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                        min="0.0001"
                                                        step="any"
                                                        required
                                                    />
                                                </div>
                                                {isAdmin && (
                                                    <div className="w-36 lg:w-44 shrink-0">
                                                        <label className="block text-xs text-gray-500 mb-1">
                                                            ต้นทุนโอน/หน่วย (฿)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            value={item.unitCost}
                                                            onChange={(e) =>
                                                                updateItem(
                                                                    idx,
                                                                    'unitCost',
                                                                    parseFloat(e.target.value) || 0
                                                                )
                                                            }
                                                            onFocus={(e) => e.target.select()}
                                                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm text-right tabular-nums font-medium bg-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            min="0"
                                                            step="0.01"
                                                        />
                                                    </div>
                                                )}
                                                <div className="w-40 lg:w-48 shrink-0">
                                                    <label className="block text-xs text-gray-500 mb-1">
                                                        เข้าคลัง
                                                    </label>
                                                    <select
                                                        value={item.warehouseId}
                                                        onChange={(e) =>
                                                            updateItem(idx, 'warehouseId', e.target.value)
                                                        }
                                                        className={`w-full px-2.5 py-2 rounded-lg border text-sm bg-white ${
                                                            isCustomWarehouse
                                                                ? 'border-orange-300 text-orange-700 font-medium'
                                                                : 'border-gray-200 text-gray-600'
                                                        }`}
                                                    >
                                                        {warehouses.map((w) => (
                                                            <option key={w.id} value={w.id}>
                                                                {w.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => removeItem(idx)}
                                                    className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0 mb-0.5"
                                                    title="ลบรายการ"
                                                >
                                                    🗑️
                                                </button>
                                            </div>

                                            <div className="flex items-center gap-3 pt-1 border-t border-gray-200/50 text-xs">
                                                <div className="flex items-center gap-1.5 w-44">
                                                    <span className="shrink-0 text-gray-400 font-medium">
                                                        Lot:
                                                    </span>
                                                    <input
                                                        type="text"
                                                        value={item.lotNo}
                                                        onChange={(e) =>
                                                            updateItem(idx, 'lotNo', e.target.value)
                                                        }
                                                        className="w-full px-2 py-1 rounded-md border border-gray-200 text-xs bg-white"
                                                        placeholder="LOT-xxx (ถ้ามี)"
                                                    />
                                                </div>
                                                <div className="flex items-center gap-1.5 flex-1 max-w-md">
                                                    <span className="shrink-0 text-gray-400 font-medium">
                                                        หมายเหตุ:
                                                    </span>
                                                    <input
                                                        type="text"
                                                        value={item.notes}
                                                        onChange={(e) =>
                                                            updateItem(idx, 'notes', e.target.value)
                                                        }
                                                        className="w-full px-2 py-1 rounded-md border border-gray-200 text-xs bg-white"
                                                        placeholder="เช่น รหัสต้นทาง หรือหมายเหตุรายการ..."
                                                    />
                                                </div>
                                                {isAdmin && (
                                                    <div className="ml-auto text-right tabular-nums">
                                                        <span className="text-gray-400">รวมต้นทุน: </span>
                                                        <span className="font-semibold text-teal-700">
                                                            {formatCurrency(lineCost)}
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* Mobile Stacked Card */}
                                        <div className="sm:hidden space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-semibold text-gray-400">
                                                    #{idx + 1}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => removeItem(idx)}
                                                    className="text-xs text-red-400 hover:text-red-600 hover:bg-red-50 px-2 py-1 rounded-lg"
                                                >
                                                    🗑️ ลบ
                                                </button>
                                            </div>
                                            <div>
                                                <label className="block text-xs text-gray-500 mb-1">
                                                    สินค้า
                                                </label>
                                                <BranchProductPicker
                                                    products={products}
                                                    value={item.productId}
                                                    onChange={(pid, prod) =>
                                                        handleProductSelect(idx, pid, prod)
                                                    }
                                                />
                                            </div>
                                            <div className={`grid ${isAdmin ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                                                <div>
                                                    <label className="block text-xs text-gray-500 mb-1">
                                                        จำนวน
                                                    </label>
                                                    <input
                                                        type="number"
                                                        value={item.quantity}
                                                        onChange={(e) =>
                                                            updateItem(
                                                                idx,
                                                                'quantity',
                                                                parseFloat(e.target.value) || 0
                                                            )
                                                        }
                                                        onFocus={(e) => e.target.select()}
                                                        className="w-full px-3 py-2.5 rounded-lg border border-gray-200 text-sm text-right tabular-nums bg-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                        min="0.0001"
                                                        step="any"
                                                        required
                                                    />
                                                </div>
                                                {isAdmin && (
                                                    <div>
                                                        <label className="block text-xs text-gray-500 mb-1">
                                                            ต้นทุนโอน/หน่วย (฿)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            value={item.unitCost}
                                                            onChange={(e) =>
                                                                updateItem(
                                                                    idx,
                                                                    'unitCost',
                                                                    parseFloat(e.target.value) || 0
                                                                )
                                                            }
                                                            onFocus={(e) => e.target.select()}
                                                            className="w-full px-3 py-2.5 rounded-lg border border-gray-200 text-sm text-right tabular-nums font-medium bg-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            min="0"
                                                            step="0.01"
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <label className="text-xs text-gray-400 shrink-0">
                                                    เข้าคลัง:
                                                </label>
                                                <select
                                                    value={item.warehouseId}
                                                    onChange={(e) =>
                                                        updateItem(idx, 'warehouseId', e.target.value)
                                                    }
                                                    className={`flex-1 px-2 py-1.5 rounded-lg border text-xs bg-white min-w-0 ${
                                                        isCustomWarehouse
                                                            ? 'border-orange-300 text-orange-700 font-medium'
                                                            : 'border-gray-200 text-gray-600'
                                                    }`}
                                                >
                                                    {warehouses.map((w) => (
                                                        <option key={w.id} value={w.id}>
                                                            {w.name}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                                <input
                                                    type="text"
                                                    value={item.lotNo}
                                                    onChange={(e) =>
                                                        updateItem(idx, 'lotNo', e.target.value)
                                                    }
                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs bg-white"
                                                    placeholder="Lot No. (ถ้ามี)"
                                                />
                                                <input
                                                    type="text"
                                                    value={item.notes}
                                                    onChange={(e) =>
                                                        updateItem(idx, 'notes', e.target.value)
                                                    }
                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs bg-white"
                                                    placeholder="หมายเหตุรายการ"
                                                />
                                            </div>
                                            {isAdmin && (
                                                <div className="pt-1 border-t border-gray-200/50 text-right text-xs tabular-nums">
                                                    <span className="text-gray-400">รวมต้นทุน: </span>
                                                    <span className="font-semibold text-teal-700">
                                                        {formatCurrency(lineCost)}
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}

                            <button
                                type="button"
                                onClick={addItem}
                                className="w-full py-2.5 rounded-xl border-2 border-dashed border-gray-200 text-sm text-gray-400 hover:border-teal-300 hover:text-teal-600 transition-colors"
                            >
                                + เพิ่มรายการ
                            </button>
                        </div>
                    )}

                    {isAdmin && items.length > 0 && (
                        <div className="mt-4 pt-4 border-t border-gray-100 flex justify-end">
                            <div className="w-full sm:w-80 flex items-center justify-between">
                                <span className="text-sm font-semibold text-gray-700">
                                    มูลค่าต้นทุนรับโอนรวม
                                </span>
                                <span className="text-xl font-bold text-teal-600 tabular-nums">
                                    {formatCurrency(totalCost)}
                                </span>
                            </div>
                        </div>
                    )}
                </div>

                {/* Submit Actions */}
                <div className="flex gap-3">
                    <button
                        type="button"
                        onClick={() => router.push('/transfers?tab=branch')}
                        className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-medium text-sm hover:bg-gray-50"
                    >
                        ยกเลิก
                    </button>
                    <button
                        type="submit"
                        disabled={loading || items.length === 0}
                        className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-teal-500 to-emerald-600 text-white font-medium text-sm hover:from-teal-600 hover:to-emerald-700 shadow-md shadow-teal-200 disabled:opacity-50"
                    >
                        {loading ? 'กำลังบันทึก...' : '💾 บันทึกใบรับโอน (รอ ADMIN อนุมัติ)'}
                    </button>
                </div>
            </form>

            <AlertModal
                open={alertModal.open}
                onClose={() => setAlertModal((prev) => ({ ...prev, open: false }))}
                message={alertModal.message}
                type={alertModal.type}
                title={alertModal.title}
            />
        </div>
    );
}
