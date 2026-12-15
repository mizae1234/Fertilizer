import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerUser } from '@/lib/server-auth';
import {
    getCancelledGrNumbers,
    buildActiveReceiveTxWhere,
    pickLatestReceiveCost,
} from '@/lib/stock-cost-queries';

export const dynamic = 'force-dynamic';

export async function GET(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const url = new URL(request.url);
    const txFrom = url.searchParams.get('txFrom');
    const txTo = url.searchParams.get('txTo');

    // Build stockTransactions where clause
    const txWhere: Record<string, unknown> = {};
    if (txFrom) txWhere.createdAt = { ...(txWhere.createdAt as object || {}), gte: new Date(txFrom) };
    if (txTo) {
        const toDate = new Date(txTo);
        toDate.setHours(23, 59, 59, 999);
        txWhere.createdAt = { ...(txWhere.createdAt as object || {}), lte: toDate };
    }

    try {
        const product = await prisma.product.findUnique({
            where: { id },
            include: {
                productGroup: { select: { name: true } },
                productStocks: {
                    where: { warehouse: { deletedAt: null, isActive: true } },
                    include: { warehouse: { select: { id: true, name: true } } },
                    orderBy: [{ warehouse: { isMain: 'desc' } }, { warehouse: { name: 'asc' } }],
                },
                productPrices: {
                    include: { customerGroup: { select: { name: true } }, productUnit: { select: { id: true, unitName: true } } },
                },
                productUnits: {
                    orderBy: [{ isBaseUnit: 'desc' }, { conversionRate: 'asc' }],
                },
                priceTiers: {
                    include: { productUnit: { select: { id: true, unitName: true } } },
                    orderBy: [{ productUnitId: 'asc' }, { minQuantity: 'asc' }],
                },
                stockTransactions: {
                    where: Object.keys(txWhere).length > 0 ? txWhere : undefined,
                    include: {
                        warehouse: { select: { name: true } },
                        user: { select: { name: true } },
                    },
                    orderBy: { createdAt: 'desc' },
                    take: 200,
                },
                goodsReceiveItems: {
                    where: {
                        goodsReceive: {
                            deletedAt: null,
                        },
                    },
                    include: {
                        goodsReceive: {
                            select: {
                                id: true,
                                grNumber: true,
                                receivedDate: true,
                                status: true,
                                discount: true,
                                discountPercent: true,
                                vatRate: true,
                                vatAmount: true,
                                totalAmount: true,
                                notes: true,
                                cancelReason: true,
                                cancelledAt: true,
                                vendor: { select: { id: true, name: true } },
                                createdBy: { select: { name: true } },
                                cancelledBy: { select: { name: true } },
                            },
                        },
                        warehouse: { select: { id: true, name: true } },
                    },
                    take: 100,
                },
                productLogs: {
                    include: { user: { select: { name: true } } },
                    orderBy: { createdAt: 'desc' },
                    take: 100,
                },
            },
        });

        if (!product) {
            return NextResponse.json({ error: 'ไม่พบสินค้า' }, { status: 404 });
        }

        // Sort goods receive items descending by receivedDate
        if (product && product.goodsReceiveItems) {
            product.goodsReceiveItems.sort((a, b) => {
                const dateA = new Date(a.goodsReceive?.receivedDate || 0).getTime();
                const dateB = new Date(b.goodsReceive?.receivedDate || 0).getTime();
                return dateB - dateA;
            });
        }

        // When date filter is applied, compute sum of transactions AFTER the filter
        // so the client can calculate accurate starting balance
        let txSumAfterFilter: number | null = null;
        let txSumAfterFilterPerWarehouse: Record<string, number> = {};
        if (txFrom || txTo) {
            const afterWhere: Record<string, unknown> = { productId: id };
            if (txTo) {
                const toDate = new Date(txTo);
                toDate.setHours(23, 59, 59, 999);
                afterWhere.createdAt = { gt: toDate };
            }
            // If only txFrom is set (no txTo), we don't need afterSum since newest tx = current stock
            if (txTo) {
                const [afterAgg, afterWarehouseAgg] = await Promise.all([
                    prisma.stockTransaction.aggregate({
                        where: afterWhere,
                        _sum: { quantity: true },
                    }),
                    prisma.stockTransaction.groupBy({
                        by: ['warehouseId'],
                        where: afterWhere,
                        _sum: { quantity: true },
                    }),
                ]);
                txSumAfterFilter = afterAgg._sum.quantity ?? 0;
                afterWarehouseAgg.forEach(item => {
                    txSumAfterFilterPerWarehouse[item.warehouseId] = item._sum.quantity ?? 0;
                });
            }
        }

        // Compute avg/last cost
        // AVG cost is now maintained as moving weighted average in product.cost
        // so we use it directly. Last cost comes from the most recent non-cancelled GR.
        const cancelledRefs = await getCancelledGrNumbers(prisma, [id]);
        const recentReceives = await prisma.stockTransaction.findMany({
            where: buildActiveReceiveTxWhere({ productId: id, cancelledRefs }),
            select: { quantity: true, unitCost: true, reference: true },
            orderBy: { createdAt: 'desc' },
            take: 50,
        });
        const computedAvgCost = Number(product.cost) || 0;
        const computedLastCost = pickLatestReceiveCost(recentReceives);

        // Serialize Decimal objects to plain values
        const result = JSON.parse(JSON.stringify(product));
        if (txSumAfterFilter !== null) {
            result.txSumAfterFilter = txSumAfterFilter;
            result.txSumAfterFilterPerWarehouse = txSumAfterFilterPerWarehouse;
        }
        result.computedAvgCost = computedAvgCost;
        result.computedLastCost = computedLastCost;

        // Enrich SALE-type transactions with actual cost from SaleItem
        const saleTxs = result.stockTransactions.filter(
            (tx: any) => ['SALE', 'SALE_CANCEL', 'SALE_RETURN'].includes(tx.type) && tx.reference
        );
        if (saleTxs.length > 0) {
            const saleNumbers = [...new Set(saleTxs.map((tx: any) => tx.reference))] as string[];
            const saleItems = await prisma.saleItem.findMany({
                where: {
                    productId: id,
                    sale: { saleNumber: { in: saleNumbers } },
                },
                select: {
                    unitCost: true,
                    unitPrice: true,
                    sale: { select: { saleNumber: true } },
                },
            });
            const costMap = new Map(
                saleItems.map(si => [si.sale.saleNumber, { actualCost: Number(si.unitCost), sellingPrice: Number(si.unitPrice) }])
            );
            for (const tx of result.stockTransactions) {
                if (['SALE', 'SALE_CANCEL', 'SALE_RETURN'].includes(tx.type) && tx.reference) {
                    const info = costMap.get(tx.reference);
                    if (info) {
                        tx.actualCost = info.actualCost;
                        tx.sellingPrice = info.sellingPrice;
                    }
                }
            }
        }

        const user = await getServerUser();
        const isStaff = user?.role === 'STAFF';
        if (isStaff) {
            result.cost = 0;
            result.costMethod = null;
            result.computedAvgCost = 0;
            result.computedLastCost = 0;
            if (result.stockTransactions) {
                result.stockTransactions.forEach((tx: any) => {
                    tx.unitCost = 0;
                    tx.actualCost = undefined;
                });
            }
            if (result.productLogs) {
                result.productLogs = result.productLogs.filter((log: any) => log.field !== 'cost' && log.field !== 'costMethod');
            }
        }

        return NextResponse.json(result);
    } catch (error: any) {
        console.error('Product GET error:', error.message);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

export async function PATCH(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const body = await request.json();

    // Only allow known Product scalar fields
    const allowedFields = [
        'name', 'description', 'posNote', 'unit', 'cost', 'costMethod', 'price', 'brand',
        'packaging', 'productGroupId', 'pointsPerUnit', 'minStock', 'isActive', 'code', 'barcode', 'imageUrl',
        'mfgDate', 'expDate'
    ];
    const user = await getServerUser();
    const isStaff = user?.role === 'STAFF';
    const userId = user?.userId || null;

    const data: Record<string, any> = {};
    for (const key of allowedFields) {
        if (key in body) {
            if (key === 'code') {
                data.code = body.code ? String(body.code).trim() : '';
            } else if (key === 'barcode') {
                data.barcode = body.barcode ? (String(body.barcode).trim() || null) : null;
            } else if (key === 'posNote') {
                data.posNote = body.posNote ? (String(body.posNote).trim() || null) : null;
            } else if (key === 'mfgDate' || key === 'expDate') {
                data[key] = body[key] ? new Date(body[key]) : null;
            } else {
                data[key] = body[key];
            }
        }
    }

    if (isStaff) {
        delete data.cost;
        delete data.costMethod;
    }

    try {
        // Check for duplicate code if code is being updated
        if (data.code) {
            const existing = await prisma.product.findFirst({
                where: { code: { equals: data.code, mode: 'insensitive' }, id: { not: id }, deletedAt: null },
                select: { id: true, name: true, code: true },
            });
            if (existing) {
                return NextResponse.json(
                    { error: `ไม่สามารถบันทึกได้ รหัสสินค้า "${data.code}" ซ้ำกับสินค้า "${existing.name}"` },
                    { status: 400 }
                );
            }
            // Free up code if held by a soft-deleted product
            const deletedWithCode = await prisma.product.findMany({
                where: { code: { equals: data.code, mode: 'insensitive' }, id: { not: id }, deletedAt: { not: null } },
                select: { id: true, code: true },
            });
            for (const dp of deletedWithCode) {
                await prisma.product.update({
                    where: { id: dp.id },
                    data: { code: `${dp.code}_DEL_${dp.id.slice(-6)}` },
                });
            }
        }

        // Check for duplicate barcode if barcode is being updated
        if (data.barcode) {
            const existingBarcode = await prisma.product.findFirst({
                where: { barcode: { equals: data.barcode, mode: 'insensitive' }, id: { not: id }, deletedAt: null },
                select: { id: true, name: true, code: true },
            });
            if (existingBarcode) {
                return NextResponse.json(
                    { error: `ไม่สามารถบันทึกได้ บาร์โค้ด "${data.barcode}" ซ้ำกับสินค้า "${existingBarcode.name}" (รหัส: ${existingBarcode.code})` },
                    { status: 400 }
                );
            }
            // Release barcode if still held by any soft-deleted product
            await prisma.product.updateMany({
                where: { barcode: { equals: data.barcode, mode: 'insensitive' }, id: { not: id }, deletedAt: { not: null } },
                data: { barcode: null },
            });
        }

        // Fetch old product data for comparison
        const oldProduct = await prisma.product.findUnique({ where: { id } });
        if (!oldProduct) {
            return NextResponse.json({ error: 'ไม่พบสินค้า' }, { status: 404 });
        }

        const updated = await prisma.product.update({
            where: { id },
            data,
        });

        // Create audit log entries for each changed field
        const fieldLabels: Record<string, string> = {
            name: 'ชื่อสินค้า', code: 'รหัสสินค้า', barcode: 'บาร์โค้ด', unit: 'หน่วยนับ',
            cost: 'ราคาทุน', costMethod: 'วิธีคิดต้นทุน', price: 'ราคาขาย', brand: 'แบรนด์',
            packaging: 'บรรจุภัณฑ์', productGroupId: 'กลุ่มสินค้า',
            pointsPerUnit: 'แต้มต่อหน่วย', minStock: 'สต็อกขั้นต่ำ',
            isActive: 'สถานะ', description: 'คำอธิบาย', posNote: 'หมายเหตุหน้าขาย (POS)', imageUrl: 'รูปภาพ',
            mfgDate: 'วันผลิต', expDate: 'วันหมดอายุ',
        };
        const logEntries: { field: string; oldValue: string; newValue: string; details: string }[] = [];
        for (const key of Object.keys(data)) {
            const oldVal = String(oldProduct[key as keyof typeof oldProduct] ?? '');
            const newVal = String(data[key] ?? '');
            if (oldVal !== newVal) {
                const label = fieldLabels[key] || key;
                logEntries.push({
                    field: key,
                    oldValue: oldVal,
                    newValue: newVal,
                    details: `แก้ไข${label}: "${oldVal}" → "${newVal}"`,
                });
            }
        }
        if (logEntries.length > 0) {
            await prisma.productLog.createMany({
                data: logEntries.map(e => ({
                    productId: id,
                    userId,
                    action: 'UPDATE',
                    field: e.field,
                    oldValue: e.oldValue,
                    newValue: e.newValue,
                    details: e.details,
                })),
            });
        }

        return NextResponse.json(JSON.parse(JSON.stringify(updated)));
    } catch (error: any) {
        console.error('Product PATCH error:', error.message, JSON.stringify(data));
        const target = Array.isArray(error?.meta?.target) ? error.meta.target.join(',') : String(error?.meta?.target || '');
        const msg = String(error?.message || '');
        if (error?.code === 'P2002' || msg.includes('Unique constraint failed')) {
            if (target.includes('barcode') || msg.includes('barcode')) {
                const dup = data.barcode
                    ? await prisma.product.findFirst({
                        where: { barcode: { equals: data.barcode, mode: 'insensitive' }, id: { not: id } },
                        select: { name: true, code: true, deletedAt: true },
                    }).catch(() => null)
                    : null;
                const detail = dup && !dup.deletedAt ? ` ซ้ำกับสินค้า "${dup.name}" (รหัส: ${dup.code})` : ' มีอยู่ในระบบแล้ว';
                return NextResponse.json(
                    { error: `ไม่สามารถบันทึกได้ บาร์โค้ด "${data.barcode || ''}"${detail}` },
                    { status: 400 }
                );
            }
            if (target.includes('code') || msg.includes('(`code`)')) {
                return NextResponse.json(
                    { error: `ไม่สามารถบันทึกได้ รหัสสินค้า "${data.code || ''}" ซ้ำกับสินค้าอื่นในระบบ` },
                    { status: 400 }
                );
            }
            return NextResponse.json(
                { error: 'ไม่สามารถบันทึกได้ เนื่องจากข้อมูลรหัสสินค้าหรือบาร์โค้ดซ้ำในระบบ' },
                { status: 400 }
            );
        }
        return NextResponse.json({ error: error.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูล' }, { status: 500 });
    }
}
