import { GoogleGenAI } from '@google/genai';
import { getDb } from '../db/connection.ts';
import { getActiveSectorSqlFilter } from '../pos/businessService.ts';

export interface AssistantInsightResult {
  answer: string;
  aiEngineUsed: 'gemini' | 'sqlite_analytics';
  highlights: { label: string; value: string; severity?: 'info' | 'warn' | 'critical' }[];
  suggestedActions: { title: string; detail: string; routeTarget: string }[];
}

function gatherBusinessSnapshot(businessId: string) {
  const db = getDb();
  const profile = db
    .prepare(
      `SELECT b.name, bp.primary_sector, bp.secondary_sectors_json
       FROM businesses b
       JOIN business_profiles bp ON bp.business_id = b.id
       WHERE b.id = ?`
    )
    .get(businessId) as any;

  const sectorFilter = getActiveSectorSqlFilter(businessId);
  const lowStock = db
    .prepare(
      `SELECT id, name, barcode, category_name, stock, min_stock_alert, price, cost_price
       FROM products
       WHERE business_id = ? AND status = 'active' AND stock <= min_stock_alert AND ${sectorFilter.sqlClause}
       ORDER BY (stock - min_stock_alert) ASC LIMIT 12`
    )
    .all(businessId, ...sectorFilter.params) as any[];

  const slowOrNegativeMargin = db
    .prepare(
      `SELECT name, price, cost_price, stock, category_name
       FROM products
       WHERE business_id = ? AND status = 'active' AND cost_price > 0 AND price <= cost_price * 1.1 AND ${sectorFilter.sqlClause}
       LIMIT 10`
    )
    .all(businessId, ...sectorFilter.params) as any[];

  const topSellers = db
    .prepare(
      `SELECT si.product_name, SUM(si.quantity) as qty, SUM(si.total) as rev
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE s.business_id = ? AND s.status = 'completed'
       GROUP BY si.product_id, si.product_name
       ORDER BY rev DESC LIMIT 8`
    )
    .all(businessId) as any[];

  const totalSales = db
    .prepare(
      `SELECT COUNT(*) as cnt, COALESCE(SUM(grand_total), 0) as sum
       FROM sales WHERE business_id = ? AND status = 'completed'`
    )
    .get(businessId) as any;

  const expiringSoon = db
    .prepare(
      `SELECT name, expiry_date, stock FROM products
       WHERE business_id = ? AND status = 'active' AND expiry_date IS NOT NULL AND expiry_date != '' AND ${sectorFilter.sqlClause}
       ORDER BY expiry_date ASC LIMIT 8`
    )
    .all(businessId, ...sectorFilter.params) as any[];

  const totalProducts = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM products WHERE business_id = ? AND status = 'active' AND ${sectorFilter.sqlClause}`
      )
      .get(businessId, ...sectorFilter.params) as any
  ).c;

  return {
    businessName: profile?.name || 'TG İşletme',
    primarySector: profile?.primary_sector || 'market',
    totalProducts,
    totalSalesCount: totalSales?.cnt || 0,
    totalRevenue: Number(totalSales?.sum || 0),
    lowStock,
    slowOrNegativeMargin,
    topSellers,
    expiringSoon,
  };
}

export async function askBusinessAssistant(
  question: string,
  businessId = 'biz-default'
): Promise<AssistantInsightResult> {
  const snapshot = gatherBusinessSnapshot(businessId);

  const highlights: AssistantInsightResult['highlights'] = [
    { label: 'Aktif Ürün', value: `${snapshot.totalProducts} kalem`, severity: 'info' },
    {
      label: 'Kritik Stok',
      value: `${snapshot.lowStock.length} ürün`,
      severity: snapshot.lowStock.length > 0 ? 'warn' : 'info',
    },
    { label: 'Toplam Ciro', value: `${snapshot.totalRevenue.toFixed(2)} TL`, severity: 'info' },
    {
      label: 'Düşük Marjlı Ürün',
      value: `${snapshot.slowOrNegativeMargin.length} kalem`,
      severity: snapshot.slowOrNegativeMargin.length > 0 ? 'critical' : 'info',
    },
  ];

  const suggestedActions: AssistantInsightResult['suggestedActions'] = [];
  if (snapshot.lowStock.length > 0) {
    suggestedActions.push({
      title: `Kritik Stok (${snapshot.lowStock.length} ürün) için Sipariş Hazırla`,
      detail: snapshot.lowStock
        .slice(0, 3)
        .map((p) => `${p.name} (Kalan: ${p.stock})`)
        .join(', '),
      routeTarget: 'mod_suppliers',
    });
  }
  if (snapshot.slowOrNegativeMargin.length > 0) {
    suggestedActions.push({
      title: 'Düşük Kâr Marjlı Fiyatları Gözden Geçir',
      detail: snapshot.slowOrNegativeMargin
        .slice(0, 3)
        .map((p) => `${p.name}: Satış ${p.price} TL / Maliyet ${p.cost_price} TL`)
        .join(' | '),
      routeTarget: 'mod_campaigns',
    });
  }
  if (snapshot.expiringSoon.length > 0) {
    suggestedActions.push({
      title: 'Yaklaşan SKT Kampanyası Planla',
      detail: snapshot.expiringSoon
        .slice(0, 3)
        .map((p) => `${p.name} (${p.expiry_date})`)
        .join(', '),
      routeTarget: 'mod_campaigns',
    });
  }

  const key = process.env.GEMINI_API_KEY;
  if (key && key !== 'MY_GEMINI_API_KEY' && key.length > 10) {
    try {
      const ai = new GoogleGenAI({
        apiKey: key,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt = `Sen TG POS İşletme Asistanısın. SADECE aşağıdaki gerçek veritabanı özetine dayanarak Türkçe yanıt ver. Veri uydurma. Fiyatları veya stokları otomatik değiştirme; sadece öneri sun.
İşletme: ${snapshot.businessName} (Sektör: ${snapshot.primarySector})
Veri Özeti JSON: ${JSON.stringify(snapshot)}
Kullanıcı Sorusu: ${question}`;
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
      });
      if (resp.text?.trim()) {
        return {
          answer: resp.text.trim(),
          aiEngineUsed: 'gemini',
          highlights,
          suggestedActions,
        };
      }
    } catch {
      // fall through cleanly to deterministic SQLite analytics report
    }
  }

  // Deterministic SQLite analytical answer (never fabricates metrics)
  const qNorm = question.toLowerCase();
  const lines: string[] = [
    `${snapshot.businessName} (${snapshot.primarySector}) gerçek veritabanı analizi:`,
    `• Toplam ${snapshot.totalProducts} aktif ürün ve tamamlanmış ${snapshot.totalSalesCount} satışta ${snapshot.totalRevenue.toFixed(2)} TL ciro kayıtlı.`,
  ];

  if (qNorm.includes('stok') || qNorm.includes('sipariş') || qNorm.includes('tüken')) {
    if (snapshot.lowStock.length === 0) {
      lines.push('• Şu anda kritik stok sınırının altında ürün bulunmuyor.');
    } else {
      lines.push(
        `• Acil tedarik önerilen kritik stok ürünleri: ${snapshot.lowStock
          .slice(0, 5)
          .map((p) => `${p.name} (${p.stock}/${p.min_stock_alert})`)
          .join(', ')}.`
      );
    }
  } else if (qNorm.includes('kâr') || qNorm.includes('marj') || qNorm.includes('fiyat')) {
    if (snapshot.slowOrNegativeMargin.length === 0) {
      lines.push('• Maliyetinin altında veya %10 kâr marjı altında ürün tespit edilmedi.');
    } else {
      lines.push(
        `• Düşük kâr marjlı ürünler (manuel onayınızla fiyat güncellenebilir): ${snapshot.slowOrNegativeMargin
          .map((p) => `${p.name} (${p.price} TL / Maliyet ${p.cost_price} TL)`)
          .join(', ')}.`
      );
    }
  } else if (snapshot.topSellers.length > 0) {
    lines.push(
      `• En çok ciro getiren ürünler: ${snapshot.topSellers
        .slice(0, 4)
        .map((t) => `${t.product_name} (${Number(t.rev).toFixed(2)} TL)`)
        .join(', ')}.`
    );
  } else {
    lines.push('• Henüz tamamlanmış satış kaydı olmadığı için en çok satanlar listesi satış sonrası oluşacaktır.');
  }

  if (snapshot.lowStock.length > 0 && !lines.some((l) => l.includes('kritik stok'))) {
    lines.push(`• Dikkat: ${snapshot.lowStock.length} ürün kritik stok seviyesinde.`);
  }

  return {
    answer: lines.join('\n'),
    aiEngineUsed: 'sqlite_analytics',
    highlights,
    suggestedActions,
  };
}
