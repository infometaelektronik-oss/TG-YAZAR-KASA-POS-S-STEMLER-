import crypto from 'node:crypto';
import { getDb, runInTransaction } from '../db/connection.ts';
import { writeAuditLog } from '../auth/authMiddleware.ts';
import { getActiveSectorSqlFilter } from './businessService.ts';
import { signHmacSha256 } from '../security/cryptoEngine.ts';
import { getSectorDefinition } from '../../shared/sectorRegistry.ts';

// 1. Digital QR Receipts
export function createOrGetDigitalReceipt(saleId: string, businessId: string): { token: string; createdAt: number } | null {
  const db = getDb();
  const sale = db
    .prepare('SELECT id, receipt_no, cashier, subtotal, vat_total, vat_breakdown_json, discount_total, grand_total, created_at FROM sales WHERE id = ? AND business_id = ?')
    .get(saleId, businessId) as any;
  if (!sale) return null;

  const existing = db
    .prepare('SELECT token, created_at FROM digital_receipts WHERE sale_id = ? AND business_id = ? LIMIT 1')
    .get(saleId, businessId) as { token: string; created_at: number } | undefined;
  if (existing) return { token: existing.token, createdAt: existing.created_at };

  const biz = db.prepare('SELECT name, address, phone, tax_number FROM businesses WHERE id = ?').get(businessId) as any;
  const items = db
    .prepare('SELECT product_name, quantity, unit, unit_price, vat_rate, total FROM sale_items WHERE sale_id = ?')
    .all(saleId) as any[];
  const payments = db
    .prepare('SELECT method, amount FROM sale_payments WHERE sale_id = ?')
    .all(saleId) as any[];

  const snapshot = {
    receiptNo: sale.receipt_no,
    businessName: biz?.name || 'TG POS İşletmesi',
    businessAddress: biz?.address || '',
    businessPhone: biz?.phone || '',
    taxNumber: biz?.tax_number || '',
    cashier: sale.cashier,
    timestamp: sale.created_at,
    items: items.map((i) => ({
      name: i.product_name,
      quantity: i.quantity,
      unit: i.unit,
      unitPrice: i.unit_price,
      vatRate: i.vat_rate,
      total: i.total,
    })),
    payments: payments.map((p) => ({ method: p.method, amount: p.amount })),
    subtotal: sale.subtotal,
    vatTotal: sale.vat_total,
    discountTotal: sale.discount_total,
    grandTotal: sale.grand_total,
    vatBreakdown: (() => {
      try {
        return JSON.parse(sale.vat_breakdown_json || '[]');
      } catch {
        return [];
      }
    })(),
  };

  const token = crypto.randomBytes(18).toString('base64url');
  const now = Date.now();
  const expiresAt = now + 90 * 24 * 60 * 60 * 1000;

  db.prepare(
    `INSERT INTO digital_receipts (token, business_id, sale_id, receipt_no, payload_json, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(token, businessId, saleId, sale.receipt_no, JSON.stringify(snapshot), now, expiresAt);

  return { token, createdAt: now };
}

export function getPublicDigitalReceiptByToken(token: string): any | null {
  const db = getDb();
  const row = db
    .prepare('SELECT token, receipt_no, payload_json, created_at, expires_at FROM digital_receipts WHERE token = ?')
    .get(token) as any;
  if (!row) return null;
  if (row.expires_at && Date.now() > Number(row.expires_at)) return null;
  try {
    return {
      token: row.token,
      receiptNo: row.receipt_no,
      issuedAt: row.created_at,
      ...JSON.parse(row.payload_json),
    };
  } catch {
    return null;
  }
}

// 2. Expenses & Accounting Export
export function listExpenses(businessId: string) {
  return getDb()
    .prepare('SELECT * FROM expenses WHERE business_id = ? ORDER BY created_at DESC LIMIT 200')
    .all(businessId);
}

export function createExpense(
  businessId: string,
  userId: string | undefined,
  input: {
    category: string;
    title: string;
    amount: number;
    vatRate?: number;
    paymentMethod?: string;
    supplierName?: string;
    invoiceNo?: string;
    expenseDate?: string;
    notes?: string;
  }
) {
  const db = getDb();
  const now = Date.now();
  const id = `exp-${now}-${crypto.randomBytes(3).toString('hex')}`;
  const dateStr = input.expenseDate || new Date(now).toISOString().slice(0, 10);

  db.prepare(
    `INSERT INTO expenses (
      id, business_id, branch_id, category, title, amount, vat_rate, payment_method,
      supplier_name, invoice_no, expense_date, notes, created_by, created_at
    ) VALUES (?, ?, 'br-main', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    businessId,
    input.category,
    input.title,
    input.amount,
    input.vatRate ?? 20,
    input.paymentMethod || 'cash',
    input.supplierName || null,
    input.invoiceNo || null,
    dateStr,
    input.notes || null,
    userId || null,
    now
  );

  return db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
}

export function deleteExpense(businessId: string, expenseId: string): boolean {
  const res = getDb()
    .prepare('DELETE FROM expenses WHERE id = ? AND business_id = ?')
    .run(expenseId, businessId);
  return res.changes > 0;
}

export function getCashierPerformanceStats(businessId: string) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT cashier,
              COUNT(*) as total_transactions,
              SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_count,
              SUM(CASE WHEN status != 'completed' THEN 1 ELSE 0 END) as refund_void_count,
              SUM(CASE WHEN status = 'completed' THEN grand_total ELSE 0 END) as total_revenue,
              SUM(CASE WHEN status = 'completed' THEN discount_total ELSE 0 END) as total_discount,
              AVG(CASE WHEN status = 'completed' THEN grand_total END) as avg_basket
       FROM sales
       WHERE business_id = ?
       GROUP BY cashier
       ORDER BY total_revenue DESC`
    )
    .all(businessId) as any[];

  return rows.map((r) => ({
    cashier: r.cashier,
    totalTransactions: Number(r.total_transactions || 0),
    completedCount: Number(r.completed_count || 0),
    refundVoidCount: Number(r.refund_void_count || 0),
    totalRevenue: Number((r.total_revenue || 0).toFixed(2)),
    totalDiscount: Number((r.total_discount || 0).toFixed(2)),
    avgBasket: Number((r.avg_basket || 0).toFixed(2)),
  }));
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildAccountingExport(businessId: string, format: 'csv' | 'xml'): {
  mimeType: string;
  filename: string;
  body: string;
} {
  const db = getDb();
  const sales = db
    .prepare("SELECT id, receipt_no, cashier, subtotal, vat_total, discount_total, grand_total, status, created_at FROM sales WHERE business_id = ? ORDER BY created_at DESC LIMIT 500")
    .all(businessId) as any[];
  const expenses = db
    .prepare('SELECT id, category, title, amount, vat_rate, payment_method, invoice_no, expense_date, created_at FROM expenses WHERE business_id = ? ORDER BY created_at DESC LIMIT 500')
    .all(businessId) as any[];

  if (format === 'xml') {
    const salesXml = sales
      .map(
        (s) =>
          `    <Sale id="${escapeXml(s.id)}" receiptNo="${escapeXml(s.receipt_no)}" date="${new Date(s.created_at).toISOString()}" status="${escapeXml(s.status)}">` +
          `<Cashier>${escapeXml(s.cashier)}</Cashier><Subtotal>${Number(s.subtotal).toFixed(2)}</Subtotal><VatTotal>${Number(s.vat_total).toFixed(2)}</VatTotal><DiscountTotal>${Number(s.discount_total).toFixed(2)}</DiscountTotal><GrandTotal>${Number(s.grand_total).toFixed(2)}</GrandTotal></Sale>`
      )
      .join('\n');
    const expXml = expenses
      .map(
        (e) =>
          `    <Expense id="${escapeXml(e.id)}" date="${escapeXml(e.expense_date)}" category="${escapeXml(e.category)}">` +
          `<Title>${escapeXml(e.title)}</Title><Amount>${Number(e.amount).toFixed(2)}</Amount><VatRate>${Number(e.vat_rate)}</VatRate><InvoiceNo>${escapeXml(e.invoice_no || '')}</InvoiceNo></Expense>`
      )
      .join('\n');

    return {
      mimeType: 'application/xml; charset=utf-8',
      filename: `tg-pos-muhasebe-${new Date().toISOString().slice(0, 10)}.xml`,
      body: `<?xml version="1.0" encoding="UTF-8"?>\n<AccountingLedger businessId="${escapeXml(businessId)}">\n  <Sales>\n${salesXml}\n  </Sales>\n  <Expenses>\n${expXml}\n  </Expenses>\n</AccountingLedger>\n`,
    };
  }

  const sanitizeCsvCell = (raw: unknown): string => {
    const str = String(raw ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str.trimStart()) ? `'${str}` : str;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const lines = [
    'Tur,BelgeNo,Tarih,Aciklama,KategoriVeyaKasiyer,KDVOraniVeyaKDVTutari,Tutar,Durum',
  ];
  for (const s of sales) {
    lines.push(
      `GELIR,${sanitizeCsvCell(s.receipt_no)},"${new Date(s.created_at).toISOString()}",${sanitizeCsvCell(`Satis ${s.receipt_no}`)},${sanitizeCsvCell(s.cashier)},${Number(s.vat_total).toFixed(2)},${Number(s.grand_total).toFixed(2)},${sanitizeCsvCell(s.status)}`
    );
  }
  for (const e of expenses) {
    lines.push(
      `GIDER,${sanitizeCsvCell(e.invoice_no || e.id)},${sanitizeCsvCell(e.expense_date)},${sanitizeCsvCell(e.title)},${sanitizeCsvCell(e.category)},%${Number(e.vat_rate)},-${Number(e.amount).toFixed(2)},odendi`
    );
  }
  return {
    mimeType: 'text/csv; charset=utf-8',
    filename: `tg-pos-muhasebe-${new Date().toISOString().slice(0, 10)}.csv`,
    body: '\uFEFF' + lines.join('\n'),
  };
}

// 3. Auto PO Suggestions & Smart Pricing Suggestions
export function getAutoPoSuggestions(businessId: string) {
  const db = getDb();
  const sectorFilter = getActiveSectorSqlFilter(businessId);
  const rows = db
    .prepare(
      `SELECT id, barcode, name, category_name, stock, min_stock_alert, cost_price, price, unit, expiry_date
       FROM products
       WHERE business_id = ? AND status = 'active' AND stock <= min_stock_alert AND ${sectorFilter.sqlClause}
       ORDER BY (stock - min_stock_alert) ASC, stock ASC
       LIMIT 100`
    )
    .all(businessId, ...sectorFilter.params) as any[];

  return rows.map((r) => {
    const deficit = Math.max(1, Math.ceil((r.min_stock_alert || 5) * 3 - (r.stock || 0)));
    const unitCost = Number(r.cost_price || r.price * 0.72 || 0);
    return {
      productId: r.id,
      barcode: r.barcode,
      name: r.name,
      category: r.category_name,
      currentStock: Number(r.stock || 0),
      minStockAlert: Number(r.min_stock_alert || 5),
      suggestedOrderQty: deficit,
      unitCost: Number(unitCost.toFixed(2)),
      estimatedOrderCost: Number((deficit * unitCost).toFixed(2)),
      unit: r.unit || 'piece',
    };
  });
}

export function getSmartPriceSuggestions(businessId: string) {
  const db = getDb();
  const pSectorFilter = getActiveSectorSqlFilter(
    businessId,
    "COALESCE(NULLIF(TRIM(p.sector_key), ''), 'market')",
    db
  );
  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.barcode, p.category_name, p.price, p.cost_price,
              AVG(sp.competitor_price) as avg_comp_price,
              AVG(sp.web_price) as avg_web_price,
              MAX(sp.recommended_price) as max_rec_price
       FROM products p
       LEFT JOIN supplier_prices sp ON sp.product_id = p.id AND sp.price_status = 'verified'
       WHERE p.business_id = ? AND p.status = 'active' AND ${pSectorFilter.sqlClause}
       GROUP BY p.id
       LIMIT 150`
    )
    .all(businessId, ...pSectorFilter.params) as any[];

  const suggestions: any[] = [];
  for (const r of rows) {
    const curPrice = Number(r.price || 0);
    const cost = Number(r.cost_price || 0);
    const marketRef = Number(r.avg_comp_price || r.avg_web_price || r.max_rec_price || 0);
    const currentMarginPct = curPrice > 0 ? ((curPrice - cost) / curPrice) * 100 : 0;

    let suggestedPrice: number | null = null;
    let reason = '';

    if (cost > 0 && curPrice <= cost * 1.05) {
      suggestedPrice = Number((cost * 1.25).toFixed(2));
      reason = 'Düşük kâr marjı (<%5): Maliyet + %25 sağlıklı raf marjı önerisi';
    } else if (marketRef > 0 && marketRef > curPrice * 1.12) {
      suggestedPrice = Number((marketRef * 0.97).toFixed(2));
      reason = `Piyasa ortalaması (${marketRef.toFixed(2)} TL) altında kalındı; rekabetçi %3 altı fiyat önerisi`;
    } else if (marketRef > 0 && curPrice > marketRef * 1.18 && marketRef > cost * 1.15) {
      suggestedPrice = Number((marketRef * 1.02).toFixed(2));
      reason = `Piyasa ortalamasının (%18+) üzerinde fiyat; ciro hızı için rekabetçi düzeltme`;
    }

    if (suggestedPrice && Math.abs(suggestedPrice - curPrice) >= 0.5) {
      suggestions.push({
        productId: r.id,
        name: r.name,
        barcode: r.barcode,
        category: r.category_name,
        currentPrice: curPrice,
        costPrice: cost,
        marketReferencePrice: marketRef > 0 ? Number(marketRef.toFixed(2)) : null,
        currentMarginPct: Number(currentMarginPct.toFixed(1)),
        suggestedPrice,
        reason,
      });
    }
  }
  return suggestions;
}

// 4. Cashier Anomaly Detection
export function evaluateAndRecordSaleAnomaly(options: {
  businessId: string;
  userId?: string;
  username: string;
  status: string;
  discountTotal: number;
  subtotal: number;
  grandTotal: number;
  saleId: string;
}): void {
  const db = getDb();
  const now = Date.now();

  let eventType: string | null = null;
  let severity: 'warning' | 'critical' = 'warning';
  let details: Record<string, unknown> = {};

  const discountPct = options.subtotal > 0 ? (options.discountTotal / options.subtotal) * 100 : 0;

  if (options.status === 'void' || options.status === 'refunded') {
    eventType = options.status === 'void' ? 'sale_void' : 'sale_refund';
    severity = options.grandTotal >= 500 ? 'critical' : 'warning';
    details = { grandTotal: options.grandTotal, reason: 'Kasiyer iptal/iade işlemi' };
  } else if (discountPct >= 25 || options.discountTotal >= 250) {
    eventType = 'high_discount';
    severity = discountPct >= 40 ? 'critical' : 'warning';
    details = { discountPct: Number(discountPct.toFixed(1)), discountTotal: options.discountTotal, grandTotal: options.grandTotal };
  }

  if (!eventType) return;

  const id = `anom-${now}-${crypto.randomBytes(3).toString('hex')}`;
  db.prepare(
    `INSERT INTO anomaly_events (
      id, business_id, user_id, username, event_type, severity, amount, reference_id, details_json, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`
  ).run(
    id,
    options.businessId,
    options.userId || null,
    options.username,
    eventType,
    severity,
    options.status === 'completed' ? options.discountTotal : options.grandTotal,
    options.saleId,
    JSON.stringify(details),
    now
  );
}

export function listAnomalyEvents(businessId: string) {
  return getDb()
    .prepare('SELECT * FROM anomaly_events WHERE business_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(businessId);
}

export function createManualAnomalyEvent(options: {
  businessId: string;
  userId?: string;
  username: string;
  eventType: string;
  severity?: 'warning' | 'critical';
  amount?: number;
  referenceId?: string;
  frameSnapshotRef?: string | null;
  details?: Record<string, unknown>;
}) {
  const db = getDb();
  const now = Date.now();
  const id = `anom-${now}-${crypto.randomBytes(3).toString('hex')}`;
  db.prepare(
    `INSERT INTO anomaly_events (
      id, business_id, user_id, username, event_type, severity, amount, reference_id, frame_snapshot_ref, details_json, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`
  ).run(
    id,
    options.businessId,
    options.userId || null,
    options.username,
    options.eventType,
    options.severity || 'warning',
    Number(options.amount || 0),
    options.referenceId || null,
    options.frameSnapshotRef || null,
    JSON.stringify(options.details || {}),
    now
  );
  return db.prepare('SELECT * FROM anomaly_events WHERE id = ?').get(id);
}

export function updateAnomalyEvent(options: {
  businessId: string;
  anomalyId: string;
  status?: 'open' | 'resolved' | 'dismissed';
  frameSnapshotRef?: string | null;
}) {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM anomaly_events WHERE id = ? AND business_id = ?')
    .get(options.anomalyId, options.businessId) as any;
  if (!existing) return null;
  db.prepare(
    `UPDATE anomaly_events
     SET status = COALESCE(?, status),
         frame_snapshot_ref = COALESCE(?, frame_snapshot_ref)
     WHERE id = ? AND business_id = ?`
  ).run(
    options.status ?? null,
    options.frameSnapshotRef !== undefined ? options.frameSnapshotRef : null,
    options.anomalyId,
    options.businessId
  );
  return db.prepare('SELECT * FROM anomaly_events WHERE id = ? AND business_id = ?').get(options.anomalyId, options.businessId);
}

// 5. Online Order Delivery Integration (Yemeksepeti / Trendyol / Getir)
export function ingestOnlineOrder(options: {
  businessId: string;
  platform: 'yemeksepeti' | 'trendyol' | 'getir' | 'web';
  externalOrderId: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  items: Array<{ barcode?: string; productId?: string; name: string; quantity: number; unitPrice: number }>;
}) {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM online_orders WHERE business_id = ? AND platform = ? AND external_order_id = ?')
    .get(options.businessId, options.platform, options.externalOrderId);

  if (existing) {
    return { deduplicated: true, order: existing };
  }

  return runInTransaction(() => {
    const now = Date.now();
    const orderId = `ord-${now}-${crypto.randomBytes(3).toString('hex')}`;
    let grandTotal = 0;

    for (const item of options.items) {
      grandTotal += Number(item.unitPrice || 0) * Number(item.quantity || 1);
      const prod = (
        item.productId
          ? db.prepare('SELECT id, stock FROM products WHERE id = ? AND business_id = ?').get(item.productId, options.businessId)
          : item.barcode
          ? db.prepare('SELECT id, stock FROM products WHERE barcode = ? AND business_id = ?').get(item.barcode, options.businessId)
          : null
      ) as { id: string; stock: number } | undefined;

      if (prod) {
        const nextStock = Number((prod.stock - Math.abs(item.quantity)).toFixed(3));
        db.prepare('UPDATE products SET stock = ?, updated_at = ? WHERE id = ? AND business_id = ?').run(
          nextStock,
          now,
          prod.id,
          options.businessId
        );
        db.prepare(
          `INSERT INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at)
           VALUES ('wh-main', ?, ?, ?)
           ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity = ROUND(quantity - ?, 3), updated_at = excluded.updated_at`
        ).run(prod.id, nextStock, now, Math.abs(item.quantity));
        db.prepare(
          `INSERT INTO stock_movements (id, business_id, warehouse_id, product_id, movement_type, quantity_delta, reference_id, note, created_at)
           VALUES (?, ?, 'wh-main', ?, 'online_order', ?, ?, ?, ?)`
        ).run(
          `mov-${now}-${crypto.randomBytes(2).toString('hex')}`,
          options.businessId,
          prod.id,
          -Math.abs(item.quantity),
          orderId,
          `${options.platform.toUpperCase()} #${options.externalOrderId}`,
          now
        );
      }
    }

    db.prepare(
      `INSERT INTO online_orders (
        id, business_id, platform, external_order_id, customer_name, customer_phone, customer_address,
        items_json, grand_total, status, deducted_stock, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'accepted', 1, ?, ?)`
    ).run(
      orderId,
      options.businessId,
      options.platform,
      options.externalOrderId,
      options.customerName || 'Online Müşteri',
      options.customerPhone || null,
      options.customerAddress || null,
      JSON.stringify(options.items),
      Number(grandTotal.toFixed(2)),
      now,
      now
    );

    return {
      deduplicated: false,
      order: db.prepare('SELECT * FROM online_orders WHERE id = ?').get(orderId),
    };
  });
}

// 6. Strictly Opt-In WhatsApp Notifications
export function setCustomerWhatsappOptIn(businessId: string, customerId: string, optIn: boolean): boolean {
  const res = getDb()
    .prepare('UPDATE customers SET whatsapp_opt_in = ?, whatsapp_opt_in_at = ?, updated_at = ? WHERE id = ? AND business_id = ?')
    .run(optIn ? 1 : 0, optIn ? Date.now() : null, Date.now(), customerId, businessId);
  return res.changes > 0;
}

export function queueOptInWhatsappMessage(options: {
  businessId: string;
  customerId: string;
  templateType: 'receipt' | 'order_update' | 'campaign';
  messageBody: string;
}): { ok: true; id: string } | { ok: false; status: number; error: string } {
  const db = getDb();
  const cust = db
    .prepare('SELECT id, name, phone, whatsapp_opt_in FROM customers WHERE id = ? AND business_id = ?')
    .get(options.customerId, options.businessId) as any;
  if (!cust) {
    return { ok: false, status: 404, error: 'Müşteri bulunamadı.' };
  }
  if (!cust.whatsapp_opt_in) {
    return {
      ok: false,
      status: 403,
      error: 'KVKK / WhatsApp Politikası: Müşterinin açık WhatsApp bildirim onayı (opt-in) olmadan mesaj gönderilemez.',
    };
  }
  if (!cust.phone) {
    return { ok: false, status: 400, error: 'Müşterinin kayıtlı telefon numarası yok.' };
  }

  const now = Date.now();
  const id = `wa-${now}-${crypto.randomBytes(3).toString('hex')}`;
  db.prepare(
    `INSERT INTO whatsapp_outbox (id, business_id, customer_id, phone, template_type, message_body, status, sent_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?)`
  ).run(id, options.businessId, cust.id, cust.phone, options.templateType, options.messageBody, now, now);

  writeAuditLog({
    businessId: options.businessId,
    action: 'WHATSAPP_OPTIN_QUEUED',
    entityType: 'customer',
    entityId: cust.id,
    details: { templateType: options.templateType },
  });

  return { ok: true, id };
}

export function listWhatsappOutbox(businessId: string) {
  return getDb()
    .prepare(
      `SELECT wo.*, c.name as customer_name
       FROM whatsapp_outbox wo
       LEFT JOIN customers c ON c.id = wo.customer_id
       WHERE wo.business_id = ?
       ORDER BY wo.created_at DESC LIMIT 80`
    )
    .all(businessId);
}
