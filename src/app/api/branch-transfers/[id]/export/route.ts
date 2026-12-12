import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerUser } from '@/lib/server-auth';
import * as XLSX from 'xlsx';

export const dynamic = 'force-dynamic';

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const user = await getServerUser();
    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const [bt, shopInfo] = await Promise.all([
        prisma.branchTransfer.findFirst({
            where: { id, deletedAt: null },
            include: {
                warehouse: { select: { name: true } },
                createdBy: { select: { name: true } },
                items: {
                    include: {
                        product: {
                            select: {
                                code: true,
                                barcode: true,
                                name: true,
                                unit: true,
                                brand: true,
                                packaging: true,
                                price: true,
                                pointsPerUnit: true,
                                minStock: true,
                                productGroup: { select: { name: true } },
                            },
                        },
                    },
                },
            },
        }),
        prisma.shopInfo.findUnique({ where: { id: 'shop-info' } }),
    ]);

    if (!bt) {
        return NextResponse.json({ error: 'ไม่พบเอกสารโอนสาขา' }, { status: 404 });
    }

    const sourceShopName = shopInfo?.name?.trim() || 'สาขาต้นทาง';
    const transferDateIso = bt.createdAt.toISOString();

    // Sheet 1: Machine-importable + human-readable data rows
    const importRows = bt.items.map(item => ({
        code: item.product.code,
        barcode: item.product.barcode || '',
        name: item.product.name,
        productGroup: item.product.productGroup?.name || '',
        brand: item.product.brand || '',
        packaging: item.product.packaging || '',
        unit: item.product.unit,
        quantity: item.quantity,
        unitCost: Number(item.unitCost),
        totalCost: Number(item.totalCost),
        price: Number(item.product.price || 0),
        pointsPerUnit: item.product.pointsPerUnit || 0,
        minStock: item.product.minStock ?? 10,
        lotNo: item.lotNo || '',
        itemNotes: item.notes || '',
        sourceTransferNo: bt.transferNumber,
        sourceShopName: bt.direction === 'OUT' ? sourceShopName : bt.branchName,
        destinationBranch: bt.direction === 'OUT' ? bt.branchName : sourceShopName,
        transferDate: transferDateIso,
    }));

    // Sheet 2: Thai summary report for accounting / log review
    const summaryRows: Record<string, string | number>[] = [
        { 'หัวข้อ': 'เลขที่เอกสารโอนสาขา', 'รายละเอียด': bt.transferNumber },
        { 'หัวข้อ': 'ประเภทรายการ', 'รายละเอียด': bt.direction === 'OUT' ? 'โอนออกไปสาขาอื่น' : 'รับโอนเข้าจากสาขาอื่น' },
        { 'หัวข้อ': 'สาขาต้นทาง', 'รายละเอียด': bt.direction === 'OUT' ? sourceShopName : bt.branchName },
        { 'หัวข้อ': 'สาขาปลายทาง', 'รายละเอียด': bt.direction === 'OUT' ? bt.branchName : sourceShopName },
        { 'หัวข้อ': 'คลังสินค้า', 'รายละเอียด': bt.warehouse.name },
        { 'หัวข้อ': 'สถานะ', 'รายละเอียด': bt.status },
        { 'หัวข้อ': 'ผู้ทำรายการ', 'รายละเอียด': bt.createdBy.name },
        { 'หัวข้อ': 'วัน-เวลาที่ทำรายการ', 'รายละเอียด': bt.createdAt.toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) },
        { 'หัวข้อ': 'จำนวนรายการสินค้า', 'รายละเอียด': bt.items.length },
        { 'หัวข้อ': 'มูลค่าต้นทุนรวมทั้งหมด (บาท)', 'รายละเอียด': Number(bt.totalAmount) },
        { 'หัวข้อ': 'หมายเหตุ', 'รายละเอียด': bt.notes || '-' },
    ];

    const wb = XLSX.utils.book_new();
    const wsImport = XLSX.utils.json_to_sheet(importRows);
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);

    XLSX.utils.book_append_sheet(wb, wsImport, 'BranchTransfer');
    XLSX.utils.book_append_sheet(wb, wsSummary, 'สรุปใบโอนสาขา');

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    return new NextResponse(buf, {
        status: 200,
        headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="BranchTransfer_${bt.transferNumber}.xlsx"`,
        },
    });
}
