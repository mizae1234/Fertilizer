import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerUser } from '@/lib/server-auth';
import { generateNumber } from '@/lib/generateNumber';
import { roundQty } from '@/lib/utils';
import * as XLSX from 'xlsx';

export const dynamic = 'force-dynamic';

function parseNum(val: unknown, fallback = 0): number {
    if (val === undefined || val === null || val === '') return fallback;
    if (typeof val === 'number') return isNaN(val) ? fallback : val;
    const cleaned = String(val).replace(/[,\s฿]/g, '');
    const n = parseFloat(cleaned);
    return isNaN(n) ? fallback : n;
}

function getStr(row: Record<string, unknown>, keys: string[]): string {
    for (const k of keys) {
        const foundKey = Object.keys(row).find(rk => rk.trim().toLowerCase() === k.toLowerCase());
        if (foundKey !== undefined) {
            const v = row[foundKey];
            if (v !== undefined && v !== null && String(v).trim() !== '') {
                return String(v).trim();
            }
        }
    }
    return '';
}

export async function POST(request: Request) {
    try {
        const user = await getServerUser();
        if (!user) {
            return NextResponse.json({ error: 'กรุณาเข้าสู่ระบบใหม่' }, { status: 401 });
        }

        const dbUser = await prisma.user.findFirst({
            where: { id: user.userId, deletedAt: null },
            select: { id: true, name: true, role: true },
        });
        if (!dbUser) {
            return NextResponse.json({ error: 'ไม่พบข้อมูลผู้ใช้งาน' }, { status: 401 });
        }

        const formData = await request.formData();
        const file = formData.get('file') as File | null;
        const warehouseId = String(formData.get('warehouseId') || '').trim();
        const manualSourceBranch = String(formData.get('sourceBranchName') || '').trim();
        const costMode = (String(formData.get('costMode') || 'AVG').trim().toUpperCase()) as 'AVG' | 'LAST' | 'KEEP';
        const notesInput = String(formData.get('notes') || '').trim();

        if (!file) {
            return NextResponse.json({ error: 'กรุณาเลือกไฟล์ Excel ใบโอนสาขา (.xlsx)' }, { status: 400 });
        }
        if (!warehouseId) {
            return NextResponse.json({ error: 'กรุณาเลือกคลังสินค้าปลายทางที่จะรับสินค้าเข้า' }, { status: 400 });
        }

        const warehouse = await prisma.warehouse.findFirst({
            where: { id: warehouseId, deletedAt: null, isActive: true },
            select: { id: true, name: true },
        });
        if (!warehouse) {
            return NextResponse.json({ error: 'ไม่พบคลังสินค้าปลายทางที่เลือก' }, { status: 400 });
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        const wb = XLSX.read(buffer, { type: 'buffer' });
        const sheetName = wb.SheetNames.includes('BranchTransfer') ? 'BranchTransfer' : wb.SheetNames[0];
        const ws = wb.Sheets[sheetName];
        const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });

        if (!rawRows || rawRows.length === 0) {
            return NextResponse.json({ error: 'ไม่พบรายการสินค้าในไฟล์ Excel' }, { status: 400 });
        }

        // Parse rows
        interface ParsedImportItem {
            code: string;
            barcode: string;
            name: string;
            productGroup: string;
            brand: string;
            packaging: string;
            unit: string;
            quantity: number;
            unitCost: number;
            price: number;
            pointsPerUnit: number;
            minStock: number;
            lotNo: string;
            itemNotes: string;
        }

        const parsedItems: ParsedImportItem[] = [];
        let detectedSourceTransferNo = '';
        let detectedSourceShopName = '';

        for (let i = 0; i < rawRows.length; i++) {
            const r = rawRows[i];
            const code = getStr(r, ['code', 'รหัส', 'รหัสสินค้า']);
            const name = getStr(r, ['name', 'ชื่อสินค้า', 'สินค้า', 'รายการสินค้า']);
            const qty = roundQty(parseNum(getStr(r, ['quantity', 'จำนวน', 'จำนวนที่โอน']) || r['quantity'], 0));

            if (!code && !name) continue;
            if (qty <= 0) continue;

            if (!detectedSourceTransferNo) {
                detectedSourceTransferNo = getStr(r, ['sourceTransferNo', 'เลขที่ใบโอนต้นทาง', 'transferNumber']);
            }
            if (!detectedSourceShopName) {
                detectedSourceShopName = getStr(r, ['sourceShopName', 'สาขาต้นทาง']);
            }

            const unitCost = Math.max(0, Math.round(parseNum(getStr(r, ['unitCost', 'cost', 'ต้นทุน', 'ต้นทุนต่อหน่วย', 'ต้นทุน/หน่วย']) || r['unitCost'], 0) * 100) / 100);
            const price = Math.max(0, Math.round(parseNum(getStr(r, ['price', 'sellingPrice', 'ราคาขาย']) || r['price'], 0) * 100) / 100);

            parsedItems.push({
                code,
                barcode: getStr(r, ['barcode', 'บาร์โค้ด']),
                name: name || code,
                productGroup: getStr(r, ['productGroup', 'หมวดหมู่', 'กลุ่มสินค้า']),
                brand: getStr(r, ['brand', 'ยี่ห้อ']),
                packaging: getStr(r, ['packaging', 'ขนาดบรรจุ']),
                unit: getStr(r, ['unit', 'หน่วย', 'หน่วยนับ']) || 'ชิ้น',
                quantity: qty,
                unitCost,
                price,
                pointsPerUnit: Math.max(0, Math.floor(parseNum(getStr(r, ['pointsPerUnit', 'แต้ม']) || r['pointsPerUnit'], 0))),
                minStock: Math.max(0, parseNum(getStr(r, ['minStock', 'สต็อกขั้นต่ำ']) || r['minStock'], 10)),
                lotNo: getStr(r, ['lotNo', 'lot']),
                itemNotes: getStr(r, ['itemNotes', 'หมายเหตุรายการ']),
            });
        }

        if (parsedItems.length === 0) {
            return NextResponse.json(
                { error: 'ไม่พบแถวข้อมูลสินค้าที่ถูกต้อง (ไฟล์ต้องมีคอลัมน์ code/name และ quantity มากกว่า 0)' },
                { status: 400 }
            );
        }

        const resolvedSourceBranch = manualSourceBranch || detectedSourceShopName || 'สาขาต้นทาง';

        // Guard against accidental duplicate import of the exact same source transfer number
        if (detectedSourceTransferNo) {
            const duplicateImport = await prisma.branchTransfer.findFirst({
                where: {
                    direction: 'IN',
                    sourceTransferNo: detectedSourceTransferNo,
                    status: 'APPROVED',
                    deletedAt: null,
                },
                select: { transferNumber: true },
            });
            if (duplicateImport) {
                return NextResponse.json(
                    {
                        error: `ไฟล์ใบโอนเลขที่ "${detectedSourceTransferNo}" เคยถูก Import รับเข้าสาขานี้ไปแล้ว (เอกสารรับโอน: ${duplicateImport.transferNumber}) เพื่อป้องกันสต็อกซ้ำซ้อน`,
                    },
                    { status: 400 }
                );
            }
        }

        const transferNumber = await generateNumber('BT');

        const summary = await prisma.$transaction(async (tx) => {
            // Load existing active products & groups for fast lookup
            const [existingProducts, existingGroups, lastProduct] = await Promise.all([
                tx.product.findMany({
                    where: { deletedAt: null },
                    include: {
                        productStocks: {
                            where: { warehouse: { deletedAt: null, isActive: true } },
                            select: { warehouseId: true, quantity: true, avgCost: true },
                        },
                    },
                }),
                tx.productGroup.findMany({ select: { id: true, name: true } }),
                tx.product.findFirst({
                    where: { deletedAt: null, code: { not: '' } },
                    orderBy: { code: 'desc' },
                    select: { code: true },
                }),
            ]);

            const byCode = new Map(existingProducts.map(p => [p.code.toLowerCase(), p]));
            const byBarcode = new Map(
                existingProducts.filter(p => p.barcode).map(p => [p.barcode!.toLowerCase(), p])
            );
            const groupMap = new Map(existingGroups.map(g => [g.name.toLowerCase(), g.id]));

            let nextCodeNum = 1;
            if (lastProduct) {
                const parsed = parseInt(lastProduct.code.replace(/\D/g, ''), 10);
                if (!isNaN(parsed)) nextCodeNum = parsed + 1;
            }

            let createdProducts = 0;
            let updatedProducts = 0;
            const btItemsToCreate: {
                productId: string;
                warehouseId: string;
                quantity: number;
                unitCost: number;
                totalCost: number;
                lotNo: string | null;
                notes: string | null;
            }[] = [];

            for (const row of parsedItems) {
                const paddedCode = row.code && /^\d+$/.test(row.code) ? row.code.padStart(5, '0') : row.code;
                let matched =
                    (row.code ? byCode.get(row.code.toLowerCase()) : undefined) ||
                    (paddedCode ? byCode.get(paddedCode.toLowerCase()) : undefined) ||
                    (row.barcode ? byBarcode.get(row.barcode.toLowerCase()) : undefined);

                let productId: string;

                if (matched) {
                    productId = matched.id;
                    const whStock = matched.productStocks.find(s => s.warehouseId === warehouseId);
                    const oldWhQty = roundQty(whStock?.quantity ?? 0);
                    const oldWhAvg = Number(whStock?.avgCost ?? matched.cost ?? 0);

                    const positiveOldWhQty = Math.max(0, oldWhQty);
                    const newWhAvg =
                        positiveOldWhQty + row.quantity > 0 && row.unitCost > 0
                            ? Math.round(
                                  ((positiveOldWhQty * oldWhAvg + row.quantity * row.unitCost) /
                                      (positiveOldWhQty + row.quantity)) *
                                      100
                              ) / 100
                            : oldWhAvg || row.unitCost;
                    const nextWhQty = roundQty(oldWhQty + row.quantity);

                    await tx.productStock.upsert({
                        where: {
                            productId_warehouseId: {
                                productId,
                                warehouseId,
                            },
                        },
                        update: {
                            quantity: nextWhQty,
                            avgCost: newWhAvg,
                            ...(row.unitCost > 0 ? { lastCost: row.unitCost } : {}),
                        },
                        create: {
                            productId,
                            warehouseId,
                            quantity: row.quantity,
                            avgCost: row.unitCost || oldWhAvg,
                            lastCost: row.unitCost || oldWhAvg,
                        },
                    });

                    // Calculate updated Product.cost based on selected costMode
                    const oldProductCost = Number(matched.cost || 0);
                    const totalOldBranchQty = matched.productStocks.reduce(
                        (s, ps) => s + Math.max(0, roundQty(ps.quantity)),
                        0
                    );

                    let nextProductCost = oldProductCost;
                    let nextCostMethod = matched.costMethod;

                    if (costMode === 'AVG' && row.unitCost > 0) {
                        nextProductCost =
                            totalOldBranchQty > 0
                                ? Math.round(
                                      ((totalOldBranchQty * oldProductCost + row.quantity * row.unitCost) /
                                          (totalOldBranchQty + row.quantity)) *
                                          100
                                  ) / 100
                                : row.unitCost;
                        nextCostMethod = 'AVG';
                    } else if (costMode === 'LAST' && row.unitCost > 0) {
                        nextProductCost = row.unitCost;
                        nextCostMethod = 'LAST';
                    } else if (costMode === 'KEEP' && oldProductCost === 0 && row.unitCost > 0) {
                        nextProductCost = row.unitCost;
                    }

                    if (nextProductCost !== oldProductCost || nextCostMethod !== matched.costMethod) {
                        await tx.product.update({
                            where: { id: productId },
                            data: {
                                cost: nextProductCost,
                                costMethod: nextCostMethod,
                            },
                        });
                        if (nextProductCost !== oldProductCost) {
                            await tx.productLog.create({
                                data: {
                                    productId,
                                    userId: dbUser.id,
                                    action: 'COST_UPDATE',
                                    field: 'cost',
                                    oldValue: String(oldProductCost),
                                    newValue: String(nextProductCost),
                                    details: `อัปเดตต้นทุนจากรับโอนสาขา ${resolvedSourceBranch} (${transferNumber}): ฿${oldProductCost} → ฿${nextProductCost} (${costMode})`,
                                },
                            });
                        }
                    }

                    // Update in-memory snapshot in case the file has multiple rows for the same product
                    if (whStock) {
                        whStock.quantity = nextWhQty;
                        whStock.avgCost = newWhAvg as unknown as typeof whStock.avgCost;
                    } else {
                        matched.productStocks.push({
                            warehouseId,
                            quantity: row.quantity,
                            avgCost: (row.unitCost || oldWhAvg) as unknown as typeof matched.cost,
                        });
                    }
                    matched.cost = nextProductCost as unknown as typeof matched.cost;
                    updatedProducts++;
                } else {
                    // Product does not exist in destination branch -> create automatically!
                    let newCode = row.code;
                    if (!newCode || byCode.has(newCode.toLowerCase())) {
                        do {
                            newCode = String(nextCodeNum).padStart(5, '0');
                            nextCodeNum++;
                        } while (byCode.has(newCode.toLowerCase()));
                    }

                    let cleanBarcode: string | null = row.barcode || null;
                    if (cleanBarcode && byBarcode.has(cleanBarcode.toLowerCase())) {
                        cleanBarcode = null;
                    }
                    if (cleanBarcode) {
                        // Clear barcode from any soft-deleted product so unique index won't collide
                        await tx.product.updateMany({
                            where: { barcode: { equals: cleanBarcode, mode: 'insensitive' }, deletedAt: { not: null } },
                            data: { barcode: null },
                        });
                    }

                    // Also ensure soft-deleted product doesn't collide on `code`
                    const softDeletedSameCode = await tx.product.findFirst({
                        where: { code: { equals: newCode, mode: 'insensitive' }, deletedAt: { not: null } },
                        select: { id: true, code: true },
                    });
                    if (softDeletedSameCode) {
                        await tx.product.update({
                            where: { id: softDeletedSameCode.id },
                            data: { code: `${softDeletedSameCode.code}_DEL_${Date.now()}` },
                        });
                    }

                    let productGroupId: string | null = null;
                    if (row.productGroup) {
                        const gKey = row.productGroup.toLowerCase();
                        if (groupMap.has(gKey)) {
                            productGroupId = groupMap.get(gKey)!;
                        } else {
                            const createdGroup = await tx.productGroup.create({
                                data: { name: row.productGroup },
                            });
                            groupMap.set(gKey, createdGroup.id);
                            productGroupId = createdGroup.id;
                        }
                    }

                    const createdProd = await tx.product.create({
                        data: {
                            code: newCode,
                            barcode: cleanBarcode,
                            name: row.name,
                            unit: row.unit,
                            cost: row.unitCost,
                            costMethod: costMode === 'LAST' ? 'LAST' : 'AVG',
                            price: row.price,
                            brand: row.brand || null,
                            packaging: row.packaging || null,
                            productGroupId,
                            pointsPerUnit: row.pointsPerUnit,
                            minStock: row.minStock,
                            productUnits: {
                                create: {
                                    unitName: row.unit,
                                    conversionRate: 1,
                                    sellingPrice: row.price,
                                    isBaseUnit: true,
                                },
                            },
                            productStocks: {
                                create: {
                                    warehouseId,
                                    quantity: row.quantity,
                                    avgCost: row.unitCost,
                                    lastCost: row.unitCost,
                                },
                            },
                        },
                        include: {
                            productStocks: {
                                select: { warehouseId: true, quantity: true, avgCost: true },
                            },
                        },
                    });

                    await tx.productLog.create({
                        data: {
                            productId: createdProd.id,
                            userId: dbUser.id,
                            action: 'CREATE',
                            details: `สร้างสินค้าอัตโนมัติจากไฟล์รับโอนสาขา ${resolvedSourceBranch} (${transferNumber}) จำนวน ${row.quantity} ${row.unit} @ ทุน ฿${row.unitCost}`,
                        },
                    });

                    byCode.set(createdProd.code.toLowerCase(), createdProd);
                    if (createdProd.barcode) byBarcode.set(createdProd.barcode.toLowerCase(), createdProd);

                    productId = createdProd.id;
                    createdProducts++;
                }

                const totalCost = Math.round(row.quantity * row.unitCost * 100) / 100;
                btItemsToCreate.push({
                    productId,
                    warehouseId,
                    quantity: row.quantity,
                    unitCost: row.unitCost,
                    totalCost,
                    lotNo: row.lotNo || null,
                    notes: row.itemNotes || null,
                });

                await tx.stockTransaction.create({
                    data: {
                        productId,
                        warehouseId,
                        type: 'BRANCH_TRANSFER_IN',
                        quantity: row.quantity,
                        unitCost: row.unitCost,
                        reference: transferNumber,
                        lotNo: row.lotNo || null,
                        userId: dbUser.id,
                        notes: `รับโอนจากสาขา ${resolvedSourceBranch}${detectedSourceTransferNo ? ` (อ้างอิง ${detectedSourceTransferNo})` : ''}`,
                    },
                });
            }

            const totalAmount = Math.round(
                btItemsToCreate.reduce((s, it) => s + it.totalCost, 0) * 100
            ) / 100;

            const createdBt = await tx.branchTransfer.create({
                data: {
                    transferNumber,
                    direction: 'IN',
                    branchName: resolvedSourceBranch,
                    sourceTransferNo: detectedSourceTransferNo || null,
                    warehouseId,
                    status: 'APPROVED',
                    totalAmount,
                    notes:
                        notesInput ||
                        (detectedSourceTransferNo
                            ? `Import รับโอนจากสาขา ${resolvedSourceBranch} (อ้างอิงใบโอนต้นทาง ${detectedSourceTransferNo})`
                            : `Import รับโอนจากสาขา ${resolvedSourceBranch}`),
                    createdById: dbUser.id,
                    items: {
                        create: btItemsToCreate,
                    },
                },
            });

            return {
                id: createdBt.id,
                transferNumber: createdBt.transferNumber,
                sourceTransferNo: detectedSourceTransferNo || null,
                sourceBranch: resolvedSourceBranch,
                totalItems: btItemsToCreate.length,
                createdProducts,
                updatedProducts,
                totalAmount,
            };
        });

        return NextResponse.json({ data: summary });
    } catch (error: unknown) {
        console.error('Branch transfer import error:', error);
        return NextResponse.json(
            { error: (error as Error)?.message || 'เกิดข้อผิดพลาดในการ Import ไฟล์โอนสาขา' },
            { status: 500 }
        );
    }
}
