'use server';

import { prisma } from '@/lib/prisma';
import { getDateRange } from './utils';
import { isServerAdmin } from '@/lib/server-auth';
import { roundQty } from '@/lib/utils';

// ==================== FINANCIAL REPORTS ====================

export async function getCashFlowReport(dateFrom?: string, dateTo?: string) {
    if (!(await isServerAdmin())) {
        throw new Error('ไม่มีสิทธิ์เข้าถึงข้อมูล');
    }
    const dateRange = getDateRange(dateFrom, dateTo);

    const sales = await prisma.sale.findMany({
        where: {
            status: 'APPROVED',
            deletedAt: null,
            ...(dateRange ? { createdAt: dateRange } : {}),
        },
        select: {
            id: true,
            totalAmount: true,
            paymentMethod: true,
            payments: true,
            createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
    });

    let cashTotal = 0;
    let transferTotal = 0;
    let chequeTotal = 0;
    let creditTotal = 0;

    for (const sale of sales) {
        const amount = Number(sale.totalAmount);
        if (sale.payments && typeof sale.payments === 'object' && Array.isArray(sale.payments)) {
            for (const p of sale.payments as { method: string; amount: number }[]) {
                switch (p.method) {
                    case 'CASH': cashTotal += Number(p.amount); break;
                    case 'TRANSFER': transferTotal += Number(p.amount); break;
                    case 'CHEQUE': chequeTotal += Number(p.amount); break;
                    case 'CREDIT': creditTotal += Number(p.amount); break;
                    default: cashTotal += Number(p.amount);
                }
            }
        } else {
            switch (sale.paymentMethod) {
                case 'CASH': cashTotal += amount; break;
                case 'TRANSFER': transferTotal += amount; break;
                case 'CHEQUE': chequeTotal += amount; break;
                case 'CREDIT': creditTotal += amount; break;
                default: cashTotal += amount;
            }
        }
    }

    // AR — include debtPayments to calculate paid & remaining
    // Match overdue-bills logic: include CREDIT + SPLIT payment methods
    const arSales = await prisma.sale.findMany({
        where: {
            status: 'APPROVED',
            deletedAt: null,
            paymentMethod: { in: ['CREDIT', 'SPLIT'] },
        },
        select: {
            id: true,
            saleNumber: true,
            totalAmount: true,
            creditDueDate: true,
            createdAt: true,
            customer: { select: { name: true } },
            payments: true,
            debtPayments: {
                select: { amount: true, method: true },
            },
            debtInterests: {
                select: { amount: true },
            },
        },
        orderBy: { creditDueDate: 'asc' },
    });

    const now = new Date();
    const aging = { current: 0, days30: 0, days60: 0, days90Plus: 0 };

    // Credit breakdown tracking
    let creditGrandTotal = 0;     // ยอดเครดิตรวม
    let creditPaidCash = 0;       // ชำระเงินสดแล้ว
    let creditPaidTransfer = 0;   // ชำระโอนแล้ว
    let creditPaidCheque = 0;     // ชำระเช็คแล้ว
    let creditOutstanding = 0;    // ค้างจ่าย

    // Group AR by customer — with paid/remaining calculation
    // Uses same logic as overdue-bills page (getPaymentSplit)
    const customerMap = new Map<string, {
        customer: string;
        totalAmount: number;
        totalPaid: number;
        totalRemaining: number;
        count: number;
        items: { saleId: string; saleNumber: string; amount: number; paidAmount: number; remainingAmount: number; dueDate: string | null; createdAt: string }[];
    }>();

    for (const s of arSales) {
        const totalAmount = Number(s.totalAmount);
        const totalInterest = s.debtInterests.reduce((sum, di) => sum + Number(di.amount), 0);
        const grandTotal = totalAmount + totalInterest;

        creditGrandTotal += grandTotal;

        // Initial paid from POS (non-credit payments in the payments JSON)
        let initialPaid = 0;
        if (s.payments && typeof s.payments === 'object' && Array.isArray(s.payments)) {
            for (const p of s.payments as { method: string; amount: number }[]) {
                if (p.method === 'CASH') {
                    initialPaid += Number(p.amount);
                    creditPaidCash += Number(p.amount);
                } else if (p.method === 'TRANSFER') {
                    initialPaid += Number(p.amount);
                    creditPaidTransfer += Number(p.amount);
                } else if (p.method === 'CHEQUE') {
                    initialPaid += Number(p.amount);
                    creditPaidCheque += Number(p.amount);
                }
            }
        }

        // Subsequent debt payments
        for (const dp of s.debtPayments) {
            const dpAmount = Number(dp.amount);
            if (dp.method === 'CASH') {
                creditPaidCash += dpAmount;
            } else if (dp.method === 'TRANSFER') {
                creditPaidTransfer += dpAmount;
            } else if (dp.method === 'CHEQUE') {
                creditPaidCheque += dpAmount;
            }
        }

        const debtPaid = s.debtPayments
            .filter(dp => dp.method !== 'CREDIT')
            .reduce((sum, dp) => sum + Number(dp.amount), 0);

        const paidAmount = initialPaid + debtPaid;
        const remaining = grandTotal - paidAmount;

        if (remaining > 0.01) creditOutstanding += remaining;

        // Skip fully paid bills for AR section
        if (remaining <= 0.01) continue;

        // Aging based on remaining amount
        if (!s.creditDueDate || new Date(s.creditDueDate) > now) {
            aging.current += remaining;
        } else {
            const diff = Math.floor((now.getTime() - new Date(s.creditDueDate).getTime()) / 86400000);
            if (diff <= 30) aging.days30 += remaining;
            else if (diff <= 60) aging.days60 += remaining;
            else aging.days90Plus += remaining;
        }

        const customerName = s.customer?.name || 'ลูกค้าทั่วไป';
        if (!customerMap.has(customerName)) {
            customerMap.set(customerName, { customer: customerName, totalAmount: 0, totalPaid: 0, totalRemaining: 0, count: 0, items: [] });
        }
        const group = customerMap.get(customerName)!;
        group.totalAmount += totalAmount;
        group.totalPaid += paidAmount;
        group.totalRemaining += remaining;
        group.count++;
        group.items.push({
            saleId: s.id,
            saleNumber: s.saleNumber,
            amount: totalAmount,
            paidAmount,
            remainingAmount: remaining,
            dueDate: s.creditDueDate?.toISOString() || null,
            createdAt: s.createdAt.toISOString(),
        });
    }
    const byCustomer = Array.from(customerMap.values()).sort((a, b) => b.totalRemaining - a.totalRemaining);
    const arTotal = byCustomer.reduce((sum, c) => sum + c.totalRemaining, 0);
    const arCount = byCustomer.reduce((sum, c) => sum + c.count, 0);

    return {
        cashFlow: {
            // Actual cash received = direct cash sales + credit repaid in cash
            cash: cashTotal + creditPaidCash,
            // Actual transfer received = direct transfer sales + credit repaid in transfer
            transfer: transferTotal + creditPaidTransfer,
            // Actual cheque received = direct cheque sales + credit repaid in cheque
            cheque: chequeTotal + creditPaidCheque,
            // Outstanding credit = not yet paid
            credit: creditOutstanding,
            total: cashTotal + creditPaidCash + transferTotal + creditPaidTransfer + chequeTotal + creditPaidCheque + creditOutstanding,
        },
        ar: {
            total: arTotal,
            count: arCount,
            aging,
            byCustomer,
        },
    };
}

export async function getArProductDetails(saleIds: string[]) {
    if (!(await isServerAdmin())) {
        throw new Error('ไม่มีสิทธิ์เข้าถึงข้อมูล');
    }
    if (!saleIds || saleIds.length === 0) return [];

    const sales = await prisma.sale.findMany({
        where: {
            id: { in: saleIds },
            status: 'APPROVED',
            deletedAt: null,
        },
        select: {
            id: true,
            saleNumber: true,
            creditDueDate: true,
            createdAt: true,
            customer: { select: { name: true } },
            items: {
                select: {
                    id: true,
                    quantity: true,
                    unitPrice: true,
                    product: { select: { name: true, code: true, unit: true } },
                },
            },
            saleReturns: {
                select: { items: { select: { saleItemId: true, quantity: true } } },
            },
        },
        orderBy: { creditDueDate: 'asc' },
    });

    const rows: {
        customer: string;
        saleNumber: string;
        dueDate: string | null;
        createdAt: string;
        productName: string;
        productCode: string;
        unit: string;
        quantity: number;
        unitPrice: number;
        total: number;
    }[] = [];

    for (const sale of sales) {
        const retMap = new Map<string, number>();
        for (const sr of sale.saleReturns) {
            for (const ri of sr.items) {
                retMap.set(ri.saleItemId, (retMap.get(ri.saleItemId) || 0) + Number(ri.quantity));
            }
        }
        const customerName = sale.customer?.name || 'ลูกค้าทั่วไป';
        const dueDateIso = sale.creditDueDate?.toISOString() || null;
        const createdAtIso = sale.createdAt.toISOString();

        for (const it of sale.items) {
            const returnedQty = retMap.get(it.id) || 0;
            const remainingQty = roundQty(Math.max(0, it.quantity - returnedQty));
            if (remainingQty <= 0) continue;
            const unitPrice = Number(it.unitPrice);
            rows.push({
                customer: customerName,
                saleNumber: sale.saleNumber,
                dueDate: dueDateIso,
                createdAt: createdAtIso,
                productName: it.product.name,
                productCode: it.product.code,
                unit: it.product.unit,
                quantity: remainingQty,
                unitPrice,
                total: Math.round(remainingQty * unitPrice * 100) / 100,
            });
        }
    }

    return rows;
}

export async function getPnLReport(dateFrom?: string, dateTo?: string) {
    if (!(await isServerAdmin())) {
        throw new Error('ไม่มีสิทธิ์เข้าถึงข้อมูล');
    }
    const dateRange = getDateRange(dateFrom, dateTo);
    const saleWhere = {
        status: 'APPROVED' as const,
        deletedAt: null,
        ...(dateRange ? { createdAt: dateRange } : {}),
    };
    const expenseWhere = {
        deletedAt: null,
        ...(dateRange ? { expenseDate: dateRange } : {}),
    };

    const factoryReturnWhere = {
        status: 'APPROVED' as const,
        deletedAt: null,
        ...(dateRange ? { createdAt: dateRange } : {}),
    };

    const withdrawalWhere = {
        status: 'APPROVED' as const,
        deletedAt: null,
        ...(dateRange ? { createdAt: dateRange } : {}),
    };

    const branchOutWhere = {
        direction: 'OUT',
        status: 'APPROVED' as const,
        deletedAt: null,
        ...(dateRange ? { createdAt: dateRange } : {}),
    };

    const branchInWhere = {
        direction: 'IN',
        status: 'APPROVED' as const,
        deletedAt: null,
        ...(dateRange ? { createdAt: dateRange } : {}),
    };

    const [revenue, expenses, factoryReturns, withdrawals, branchTransfersOut, branchTransfersIn] = await Promise.all([
        prisma.sale.aggregate({ where: saleWhere, _sum: { totalAmount: true, vatAmount: true }, _count: true }),
        prisma.expense.aggregate({ where: expenseWhere, _sum: { amount: true } }),
        prisma.factoryReturn.aggregate({ where: factoryReturnWhere, _sum: { totalAmount: true } }),
        prisma.stockWithdrawal.aggregate({ where: withdrawalWhere, _sum: { totalAmount: true } }),
        prisma.branchTransfer.aggregate({ where: branchOutWhere, _sum: { totalAmount: true } }),
        prisma.branchTransfer.aggregate({ where: branchInWhere, _sum: { totalAmount: true } }),
    ]);

    // COGS — use SaleItem.unitCost (cost at time of sale), account for returns
    const saleItems = await prisma.saleItem.findMany({
        where: { sale: saleWhere },
        select: {
            id: true, productId: true, warehouseId: true, quantity: true,
            conversionRate: true,
            unitCost: true,
            sale: {
                select: {
                    id: true,
                    saleReturns: {
                        select: { items: { select: { saleItemId: true, quantity: true } } },
                    },
                },
            },
        },
    });

    // Build return map
    const retMap = new Map<string, number>();
    const processedSaleIds = new Set<string>();
    for (const si of saleItems) {
        if (si.sale && !processedSaleIds.has(si.sale.id)) {
            processedSaleIds.add(si.sale.id);
            for (const sr of si.sale.saleReturns) {
                for (const ri of sr.items) {
                    retMap.set(ri.saleItemId, (retMap.get(ri.saleItemId) || 0) + ri.quantity);
                }
            }
        }
    }

    let cogsAmount = 0;
    if (saleItems.length > 0) {
        cogsAmount = saleItems.reduce((sum, si) => {
            const returned = retMap.get(si.id) || 0;
            const remaining = si.quantity - returned;
            const rate = Number(si.conversionRate ?? 1);
            const unitCost = Number(si.unitCost);
            return sum + Math.max(0, remaining) * rate * unitCost;
        }, 0);
    }

    const grossSalesInclVat = Number(revenue._sum.totalAmount || 0);
    const salesVatAmount = Math.round(Number(revenue._sum.vatAmount || 0) * 100) / 100;
    const revenueAmount = Math.max(0, Math.round((grossSalesInclVat - salesVatAmount) * 100) / 100);
    const expenseAmount = Number(expenses._sum.amount || 0);
    const factoryReturnAmount = Number(factoryReturns._sum.totalAmount || 0);
    const withdrawalAmount = Number(withdrawals._sum.totalAmount || 0);
    const branchTransferOutAmount = Number(branchTransfersOut._sum.totalAmount || 0);
    const branchTransferInAmount = Number(branchTransfersIn._sum.totalAmount || 0);
    const grossProfit = revenueAmount - cogsAmount;
    const netProfit = grossProfit - expenseAmount - withdrawalAmount;

    const expenseByCategory = await prisma.expense.groupBy({
        by: ['category'],
        where: expenseWhere,
        _sum: { amount: true },
        orderBy: { _sum: { amount: 'desc' } },
    });

    return {
        revenue: revenueAmount,
        grossSalesInclVat,
        salesVatAmount,
        saleCount: revenue._count,
        cogs: cogsAmount,
        factoryReturnCost: factoryReturnAmount,
        withdrawalCost: withdrawalAmount,
        branchTransferOutCost: branchTransferOutAmount,
        branchTransferInCost: branchTransferInAmount,
        grossProfit,
        grossMargin: revenueAmount > 0 ? (grossProfit / revenueAmount) * 100 : 0,
        expenses: expenseAmount,
        expenseByCategory: expenseByCategory.map(e => ({ category: e.category, amount: Number(e._sum.amount || 0) })),
        netProfit,
        netMargin: revenueAmount > 0 ? (netProfit / revenueAmount) * 100 : 0,
    };
}

// ==================== P&L DETAIL (BY BILL & BY ITEM) ====================

export async function getPnLDetail(dateFrom?: string, dateTo?: string) {
    if (!(await isServerAdmin())) {
        throw new Error('ไม่มีสิทธิ์เข้าถึงข้อมูล');
    }
    const dateRange = getDateRange(dateFrom, dateTo);
    const saleWhere = {
        status: 'APPROVED' as const,
        deletedAt: null,
        ...(dateRange ? { createdAt: dateRange } : {}),
    };

    // Get all sales with their items and return data
    const sales = await prisma.sale.findMany({
        where: saleWhere,
        select: {
            id: true,
            saleNumber: true,
            totalAmount: true,
            vatAmount: true,
            discount: true,
            createdAt: true,
            customer: { select: { name: true } },
            createdBy: { select: { name: true } },
            items: {
                select: {
                    id: true,
                    productId: true,
                    warehouseId: true,
                    quantity: true,
                    unitPrice: true,
                    unitCost: true,
                    totalPrice: true,
                    conversionRate: true,
                    discount: true,
                    product: { select: { name: true, code: true } },
                },
            },
            saleReturns: {
                select: { items: { select: { saleItemId: true, quantity: true } } },
            },
        },
        orderBy: { createdAt: 'desc' },
    });

    // Per-bill aggregation
    const byBill = sales.map(sale => {
        // Build return map for this sale
        const retMap = new Map<string, number>();
        for (const sr of sale.saleReturns) {
            for (const ri of sr.items) {
                retMap.set(ri.saleItemId, (retMap.get(ri.saleItemId) || 0) + ri.quantity);
            }
        }

        const billVat = Math.max(0, Math.round(Number(sale.vatAmount || 0) * 100) / 100);
        const revenue = Math.max(0, Math.round((Number(sale.totalAmount) - billVat) * 100) / 100);
        let cogs = 0;
        for (const item of sale.items) {
            const returned = retMap.get(item.id) || 0;
            const remaining = item.quantity - returned;
            if (remaining <= 0) continue;
            const unitCost = Number(item.unitCost);
            const rate = Number(item.conversionRate ?? 1);
            cogs += remaining * rate * unitCost;
        }
        const profit = revenue - cogs;
        return {
            saleNumber: sale.saleNumber,
            customer: sale.customer?.name || '-',
            createdByName: sale.createdBy?.name || '-',
            createdAt: sale.createdAt.toISOString(),
            itemCount: sale.items.length,
            revenue,
            vatAmount: billVat,
            cogs,
            profit,
            margin: revenue > 0 ? (profit / revenue) * 100 : 0,
        };
    });

    // Per-item flat rows (exclude fully returned)
    const byItem = sales.flatMap(sale => {
        const retMap = new Map<string, number>();
        for (const sr of sale.saleReturns) {
            for (const ri of sr.items) {
                retMap.set(ri.saleItemId, (retMap.get(ri.saleItemId) || 0) + ri.quantity);
            }
        }

        // Sum up item-level discounts
        const sumAllItemDiscounts = sale.items.reduce((sum, item) => sum + Number(item.discount || 0), 0);
        // Calculate the actual bill-level discount (sale.discount includes both item-level and bill-level discounts)
        const actualBillDiscount = Math.max(0, Number(sale.discount || 0) - sumAllItemDiscounts);

        // Calculate item net values before bill-level discount to distribute actualBillDiscount proportionally
        const itemNetValues = sale.items.map(item => {
            const returned = retMap.get(item.id) || 0;
            const remaining = roundQty(item.quantity - returned);
            if (remaining <= 0) return { id: item.id, netBeforeBill: 0, remaining, grossItemRev: 0, remainingItemDiscount: 0 };
            
            const grossItemRev = remaining * Number(item.unitPrice);
            // Pro-rate item-level discount if partially returned
            const remainingItemDiscount = (remaining / item.quantity) * Number(item.discount || 0);
            const netBeforeBill = Math.max(0, grossItemRev - remainingItemDiscount);
            return { id: item.id, netBeforeBill, remaining, grossItemRev, remainingItemDiscount };
        });

        const totalNetBeforeBillDiscount = itemNetValues.reduce((s, x) => s + x.netBeforeBill, 0);

        return sale.items
            .map((item, idx) => {
                const vals = itemNetValues[idx];
                const remaining = vals.remaining;
                if (remaining <= 0) return null;
                
                const unitCost = Number(item.unitCost);
                const rate = Number(item.conversionRate ?? 1);
                
                // Distribute actual bill-level discount proportionally based on the item net before bill discount
                let itemBillDiscountShare = 0;
                if (totalNetBeforeBillDiscount > 0) {
                    itemBillDiscountShare = (vals.netBeforeBill / totalNetBeforeBillDiscount) * actualBillDiscount;
                }
                
                const revenue = vals.netBeforeBill - itemBillDiscountShare;
                const cogs = remaining * rate * unitCost;
                const profit = revenue - cogs;
                
                return {
                    saleNumber: sale.saleNumber,
                    customer: sale.customer?.name || '-',
                    createdByName: sale.createdBy?.name || '-',
                    createdAt: sale.createdAt.toISOString(),
                    productName: item.product.name,
                    productCode: item.product.code,
                    quantity: remaining,
                    unitPrice: Number(item.unitPrice),
                    unitCost,
                    revenue,
                    cogs,
                    profit,
                    margin: revenue > 0 ? (profit / revenue) * 100 : 0,
                };
            })
            .filter(Boolean) as {
                saleNumber: string; customer: string; createdByName: string; createdAt: string;
                productName: string; productCode: string; quantity: number;
                unitPrice: number; unitCost: number; revenue: number;
                cogs: number; profit: number; margin: number;
            }[];
    });

    return { byBill, byItem };
}
