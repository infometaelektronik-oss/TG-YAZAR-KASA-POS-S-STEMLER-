import { getDb, runInTransaction } from '../db/connection.ts';
import { writeAuditLog } from '../auth/authMiddleware.ts';
import type { CartItem, PaymentTender, Sale, ZReport } from '../../types/pos';

export interface CompleteSaleInput {
  businessId: string;
  branchId?: string;
  warehouseId?: string;
  receiptNo?: string;
  items: CartItem[];
  subtotal: number;
  vatTotal: number;
  vatBreakdown: { rate: number; base: number; tax: number }[];
  discountTotal: number;
  grandTotal: number;
  tendered: PaymentTender[];
  cashTendered?: number;
  changeDue?: number;
  cashier: string;
  customerId?: string;
  status?: 'completed' | 'refunded' | 'void';
  idempotencyKey?: string;
  userId?: string;
}

export function completeSaleTransaction(input: CompleteSaleInput): {
  sale: Sale;
  deduplicated: boolean;
  updatedStocks: { productId: string; stock: number }[];
} {
  const db = getDb();
  const businessId = input.businessId || 'biz-default';
  const branchId = input.branchId || 'br-main';
  const warehouseId = input.warehouseId || 'wh-main';
  const status = input.status || 'completed';
  const idempotencyKey = input.idempotencyKey || `idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  // Check idempotency key first (offline sync safe & tenant-scoped!)
  const existing = db
    .prepare('SELECT id, business_id, receipt_no, grand_total, created_at FROM sales WHERE idempotency_key = ?')
    .get(idempotencyKey) as { id: string; business_id: string; receipt_no: string; grand_total: number; created_at: number } | undefined;

  if (existing && existing.business_id !== businessId) {
    throw new Error('Bu işlem anahtarı başka bir işletmeye ait.');
  }

  if (existing) {
    return {
      deduplicated: true,
      updatedStocks: [],
      sale: {
        id: existing.id,
        businessId,
        branchId,
        receiptNo: existing.receipt_no,
        timestamp: existing.created_at,
        items: input.items,
        subtotal: input.subtotal,
        vatTotal: input.vatTotal,
        vatBreakdown: input.vatBreakdown,
        discountTotal: input.discountTotal,
        grandTotal: existing.grand_total,
        tendered: input.tendered,
        cashTendered: input.cashTendered,
        changeDue: input.changeDue || 0,
        cashier: input.cashier,
        customerId: input.customerId,
        status,
        syncStatus: 'synced',
      },
    };
  }

  return runInTransaction(() => {
    const now = Date.now();
    const saleId = `sale-${now}-${Math.random().toString(36).slice(2, 6)}`;

    // Find open shift if any
    const activeShift = db
      .prepare("SELECT id FROM cash_shifts WHERE business_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1")
      .get(businessId) as { id: string } | undefined;

    const seqRow = db
      .prepare('SELECT COUNT(*) as c FROM sales WHERE business_id = ?')
      .get(businessId) as { c: number };
    const receiptNo = input.receiptNo || `F-${String((seqRow?.c || 0) + 1).padStart(4, '0')}`;

    db.prepare(
      `INSERT INTO sales (
        id, business_id, branch_id, shift_id, receipt_no, customer_id, cashier,
        subtotal, vat_total, vat_breakdown_json, discount_total, grand_total,
        cash_tendered, change_due, status, idempotency_key, sync_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?)`
    ).run(
      saleId,
      businessId,
      branchId,
      activeShift?.id || null,
      receiptNo,
      input.customerId || null,
      input.cashier,
      input.subtotal,
      input.vatTotal,
      JSON.stringify(input.vatBreakdown || []),
      input.discountTotal,
      input.grandTotal,
      input.cashTendered ?? 0,
      input.changeDue ?? 0,
      status,
      idempotencyKey,
      now
    );

    const updatedStocks: { productId: string; stock: number }[] = [];
    const insItem = db.prepare(
      `INSERT INTO sale_items (
        id, sale_id, product_id, barcode, product_name, unit, unit_price, cost_price,
        quantity, vat_rate, discount_percent, total, serial_or_imei, variant_label
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insMov = db.prepare(
      `INSERT INTO stock_movements (
        id, business_id, warehouse_id, product_id, movement_type, quantity_delta, reference_id, note, user_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of input.items) {
      const prod = db
        .prepare('SELECT id, stock, min_stock_alert, cost_price, name FROM products WHERE id = ? AND business_id = ?')
        .get(item.productId, businessId) as
        | { id: string; stock: number; min_stock_alert: number; cost_price: number; name: string }
        | undefined;

      insItem.run(
        `si-${now}-${Math.random().toString(36).slice(2, 7)}`,
        saleId,
        item.productId,
        item.barcode,
        item.name,
        item.unit,
        item.unitPrice,
        prod?.cost_price ?? 0,
        item.quantity,
        item.vatRate,
        item.discountPercent || 0,
        item.total,
        item.serialOrImei || null,
        item.variantLabel || null
      );

      if (prod) {
        const delta = status === 'refunded' ? Math.abs(item.quantity) : -Math.abs(item.quantity);
        const nextStock = Number((prod.stock + delta).toFixed(3));
        db.prepare('UPDATE products SET stock = ?, updated_at = ? WHERE id = ? AND business_id = ?').run(
          nextStock,
          now,
          prod.id,
          businessId
        );
        db.prepare(
          `INSERT INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(warehouse_id, product_id) DO UPDATE SET
             quantity = ROUND(quantity + ?, 3),
             updated_at = excluded.updated_at`
        ).run(warehouseId, prod.id, nextStock, now, delta);

        insMov.run(
          `mov-${now}-${Math.random().toString(36).slice(2, 7)}`,
          businessId,
          warehouseId,
          prod.id,
          status === 'refunded' ? 'refund' : 'sale',
          delta,
          saleId,
          `Fiş ${receiptNo}`,
          input.userId || null,
          now
        );

        updatedStocks.push({ productId: prod.id, stock: nextStock });

        // Alert if stock just dropped below alert limit
        if (nextStock <= prod.min_stock_alert && prod.stock > prod.min_stock_alert) {
          db.prepare(
            `INSERT INTO notifications (id, business_id, severity, title, message, is_read, created_at)
             VALUES (?, ?, 'warning', ?, ?, 0, ?)`
          ).run(
            `notif-${now}-${Math.random().toString(36).slice(2, 6)}`,
            businessId,
            'Kritik Stok Uyarısı',
            `${prod.name} kritik stok limitine düştü (${nextStock}).`,
            now
          );
        }
      }

      if (item.serialOrImei) {
        db.prepare(
          `UPDATE product_serials_imei SET status = ?, sale_id = ? WHERE business_id = ? AND serial_or_imei = ?`
        ).run(status === 'refunded' ? 'returned' : 'sold', saleId, businessId, item.serialOrImei);
      }
    }

    const insPay = db.prepare(
      'INSERT INTO sale_payments (id, sale_id, method, amount, reference) VALUES (?, ?, ?, ?, ?)'
    );
    for (const tender of input.tendered) {
      insPay.run(
        `sp-${now}-${Math.random().toString(36).slice(2, 6)}`,
        saleId,
        tender.method,
        tender.amount,
        tender.reference || null
      );
    }

    // Update customer balance & loyalty points
    if (input.customerId) {
      const cust = db
        .prepare('SELECT id, name, balance, credit_limit, loyalty_points FROM customers WHERE id = ? AND business_id = ?')
        .get(input.customerId, businessId) as { id: string; name: string; balance: number; credit_limit: number; loyalty_points: number } | undefined;
      if (cust) {
        const creditAmt = input.tendered
          .filter((t) => t.method === 'credit')
          .reduce((acc, t) => acc + t.amount, 0);
        const signedCredit = status === 'refunded' ? -Math.abs(creditAmt) : creditAmt;
        const nextBalance = Number((cust.balance + signedCredit).toFixed(2));
        const earnedPts = status === 'completed' ? Math.floor(Math.max(0, input.grandTotal) / 20) : 0;
        const nextPts = Number((cust.loyalty_points + earnedPts).toFixed(1));

        db.prepare('UPDATE customers SET balance = ?, loyalty_points = ?, updated_at = ? WHERE id = ?').run(
          nextBalance,
          nextPts,
          now,
          cust.id
        );

        if (signedCredit !== 0) {
          db.prepare(
            `INSERT INTO customer_transactions (id, business_id, customer_id, tx_type, amount, balance_after, note, sale_id, created_at)
             VALUES (?, ?, ?, 'credit_sale', ?, ?, ?, ?, ?)`
          ).run(
            `ctx-${now}-${Math.random().toString(36).slice(2, 6)}`,
            businessId,
            cust.id,
            signedCredit,
            nextBalance,
            `Fiş ${receiptNo}`,
            saleId,
            now
          );

          if (status === 'completed' && cust.credit_limit > 0 && nextBalance > cust.credit_limit) {
            db.prepare(
              `INSERT INTO notifications (id, business_id, severity, title, message, is_read, created_at)
               VALUES (?, ?, 'warning', ?, ?, 0, ?)`
            ).run(
              `notif-${now}-${Math.random().toString(36).slice(2, 6)}`,
              businessId,
              'Cari Kredi Limiti Aşımı',
              `${cust.name} cari bakiyesi (${nextBalance.toFixed(2)} TL) tanımlı limiti (${cust.credit_limit.toFixed(2)} TL) aştı.`,
              now
            );
            writeAuditLog({
              businessId,
              userId: input.userId,
              username: input.cashier,
              action: 'CUSTOMER_CREDIT_LIMIT_EXCEEDED',
              entityType: 'customer',
              entityId: cust.id,
              severity: 'warning',
              details: { receiptNo, nextBalance, creditLimit: cust.credit_limit },
            });
          }
        }
      }
    }

    writeAuditLog({
      businessId,
      userId: input.userId,
      username: input.cashier,
      action: status === 'refunded' ? 'SALE_REFUND' : 'SALE_COMPLETE',
      entityType: 'sale',
      entityId: saleId,
      details: { receiptNo, grandTotal: input.grandTotal, itemCount: input.items.length },
    });

    return {
      deduplicated: false,
      updatedStocks,
      sale: {
        id: saleId,
        businessId,
        branchId,
        receiptNo,
        timestamp: now,
        items: input.items,
        subtotal: input.subtotal,
        vatTotal: input.vatTotal,
        vatBreakdown: input.vatBreakdown,
        discountTotal: input.discountTotal,
        grandTotal: input.grandTotal,
        tendered: input.tendered,
        cashTendered: input.cashTendered,
        changeDue: input.changeDue ?? 0,
        cashier: input.cashier,
        customerId: input.customerId,
        status,
        syncStatus: 'synced',
      },
    };
  });
}

export function listSalesFromDb(businessId = 'biz-default', limit = 250): Sale[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM sales WHERE business_id = ? ORDER BY created_at DESC LIMIT ?`
    )
    .all(businessId, limit) as any[];

  const getItems = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?');
  const getPayments = db.prepare('SELECT method, amount, reference FROM sale_payments WHERE sale_id = ?');

  return rows.map((s) => {
    const items = (getItems.all(s.id) as any[]).map((i) => ({
      id: i.id,
      productId: i.product_id,
      barcode: i.barcode,
      name: i.product_name,
      unit: i.unit,
      unitPrice: i.unit_price,
      quantity: i.quantity,
      vatRate: i.vat_rate === 1 || i.vat_rate === 20 ? i.vat_rate : 10,
      discountPercent: i.discount_percent,
      total: i.total,
      serialOrImei: i.serial_or_imei || undefined,
      variantLabel: i.variant_label || undefined,
    })) as CartItem[];

    const tendered = getPayments.all(s.id) as unknown as PaymentTender[];
    let vatBreakdown = [];
    try {
      vatBreakdown = JSON.parse(s.vat_breakdown_json || '[]');
    } catch {
      vatBreakdown = [];
    }

    return {
      id: s.id,
      businessId: s.business_id,
      branchId: s.branch_id,
      receiptNo: s.receipt_no,
      timestamp: s.created_at,
      items,
      subtotal: s.subtotal,
      vatTotal: s.vat_total,
      vatBreakdown,
      discountTotal: s.discount_total,
      grandTotal: s.grand_total,
      tendered,
      cashTendered: s.cash_tendered,
      changeDue: s.change_due,
      cashier: s.cashier,
      customerId: s.customer_id || undefined,
      status: s.status,
      syncStatus: s.sync_status,
    };
  });
}

export function saveZReportToDb(businessId: string, report: ZReport): void {
  const db = getDb();
  const owner = db
    .prepare('SELECT business_id FROM z_reports WHERE id = ?')
    .get(report.id) as { business_id: string } | undefined;
  if (owner && owner.business_id !== businessId) {
    throw new Error('Bu Z-Raporu kimliği başka bir işletmeye ait.');
  }
  db.prepare(
      `INSERT INTO z_reports (id, business_id, report_number, start_time, end_time, payload_json, cashier, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         report_number = excluded.report_number,
         start_time = excluded.start_time,
         end_time = excluded.end_time,
         payload_json = excluded.payload_json,
         cashier = excluded.cashier,
         created_at = excluded.created_at
       WHERE z_reports.business_id = excluded.business_id`
    )
    .run(
      report.id,
      businessId,
      report.reportNumber,
      report.startTime,
      report.endTime,
      JSON.stringify(report),
      report.cashier,
      report.createdAt
    );
}

export function listZReportsFromDb(businessId = 'biz-default'): ZReport[] {
  const rows = getDb()
    .prepare('SELECT payload_json FROM z_reports WHERE business_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(businessId) as { payload_json: string }[];
  return rows
    .map((r) => {
      try {
        return JSON.parse(r.payload_json) as ZReport;
      } catch {
        return null;
      }
    })
    .filter(Boolean) as ZReport[];
}
