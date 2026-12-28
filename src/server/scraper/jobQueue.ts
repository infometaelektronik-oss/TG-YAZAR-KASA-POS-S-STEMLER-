import { getDb } from '../db/connection.ts';
import { DEFAULT_AUTOMATION_SETTINGS } from '../db/seed.ts';
import { ingestScrapedProduct } from './autoImporter.ts';
import { fetchProductsFromSource, type SourceRecord } from './connectors.ts';
import type { AutomationSettings } from './types.ts';

class ScraperJobQueue {
  private activeControllers = new Map<string, { paused: boolean; cancelled: boolean }>();
  private schedulerTimer: NodeJS.Timeout | null = null;

  public getAutomationSettings(): AutomationSettings {
    const db = getDb();
    const row = db
      .prepare("SELECT value_json FROM automation_settings WHERE key = 'global'")
      .get() as { value_json: string } | undefined;
    if (!row) return { ...DEFAULT_AUTOMATION_SETTINGS };
    try {
      return { ...DEFAULT_AUTOMATION_SETTINGS, ...JSON.parse(row.value_json) };
    } catch {
      return { ...DEFAULT_AUTOMATION_SETTINGS };
    }
  }

  public log(options: {
    jobId?: string | null;
    sourceId?: string | null;
    level?: 'info' | 'warn' | 'error';
    module: string;
    message: string;
    details?: unknown;
  }): void {
    const db = getDb();
    db.prepare(
      `INSERT INTO scraper_logs (id, job_id, source_id, level, module, message, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      options.jobId || null,
      options.sourceId || null,
      options.level || 'info',
      options.module,
      options.message,
      options.details ? JSON.stringify(options.details) : null,
      Date.now()
    );
  }

  public async enqueueSourceScan(options: {
    sourceId?: string;
    businessId?: string;
    triggerType?: 'manual' | 'scheduled' | 'price_sync';
    waitForCompletion?: boolean;
  }): Promise<{ jobIds: string[] }> {
    const db = getDb();
    const sources = options.sourceId
      ? (options.businessId
          ? (db
              .prepare('SELECT * FROM product_sources WHERE id = ? AND business_id = ?')
              .all(options.sourceId, options.businessId) as unknown as SourceRecord[])
          : (db.prepare('SELECT * FROM product_sources WHERE id = ?').all(options.sourceId) as unknown as SourceRecord[]))
      : options.businessId
      ? (db
          .prepare('SELECT * FROM product_sources WHERE is_active = 1 AND business_id = ?')
          .all(options.businessId) as unknown as SourceRecord[])
      : (db.prepare('SELECT * FROM product_sources WHERE is_active = 1').all() as unknown as SourceRecord[]);

    const jobIds: string[] = [];
    const promises: Promise<void>[] = [];

    for (const src of sources) {
      const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const jobBusinessId = (src as any).business_id || options.businessId || 'biz-default';
      db.prepare(
        `INSERT INTO scraper_jobs (id, business_id, source_id, trigger_type, status, created_at)
         VALUES (?, ?, ?, ?, 'queued', ?)`
      ).run(jobId, jobBusinessId, src.id, options.triggerType || 'manual', Date.now());
      jobIds.push(jobId);

      const p = this.executeJob(jobId, src);
      promises.push(p);
    }

    if (options.waitForCompletion) {
      await Promise.allSettled(promises);
    }

    return { jobIds };
  }

  private async executeJob(jobId: string, source: SourceRecord): Promise<void> {
    const db = getDb();
    const ctrl = { paused: false, cancelled: false };
    this.activeControllers.set(jobId, ctrl);
    const settings = this.getAutomationSettings();

    db.prepare("UPDATE scraper_jobs SET status = 'running', started_at = ? WHERE id = ?").run(
      Date.now(),
      jobId
    );
    this.log({
      jobId,
      sourceId: source.id,
      module: 'JobQueue',
      message: `Tarama başlatıldı: ${source.name} (${source.adapter_kind})`,
    });

    try {
      const fetchRes = await fetchProductsFromSource(source);
      if (!fetchRes.success) {
        db.prepare(
          "UPDATE scraper_jobs SET status = 'failed', finished_at = ?, error_count = 1, error_message = ? WHERE id = ?"
        ).run(Date.now(), fetchRes.error || 'Kaynak erişim hatası', jobId);
        db.prepare('UPDATE product_sources SET error_count = error_count + 1, updated_at = ? WHERE id = ?').run(
          Date.now(),
          source.id
        );
        this.log({
          jobId,
          sourceId: source.id,
          level: 'error',
          module: 'Connector',
          message: fetchRes.error || 'Kaynak hatası',
        });
        return;
      }

      const items = fetchRes.items;
      db.prepare('UPDATE scraper_jobs SET total_found = ? WHERE id = ?').run(items.length, jobId);

      let processed = 0;
      let imported = 0;
      let updated = 0;
      let quarantined = 0;
      let errors = 0;

      for (const raw of items) {
        while (ctrl.paused && !ctrl.cancelled) {
          await new Promise((r) => setTimeout(r, 250));
        }
        if (ctrl.cancelled) {
          db.prepare(
            "UPDATE scraper_jobs SET status = 'cancelled', finished_at = ?, processed_count = ?, imported_count = ?, updated_count = ?, quarantined_count = ? WHERE id = ?"
          ).run(Date.now(), processed, imported, updated, quarantined, jobId);
          this.log({
            jobId,
            sourceId: source.id,
            level: 'warn',
            module: 'JobQueue',
            message: 'Tarama kullanıcı tarafından iptal edildi.',
          });
          return;
        }

        try {
          const outcome = await ingestScrapedProduct({
            jobId,
            sourceId: source.id,
            raw,
            settings,
          });
          processed++;
          if (outcome.action === 'imported') imported++;
          else if (outcome.action === 'updated') updated++;
          else if (outcome.action === 'quarantined') quarantined++;
        } catch (itemErr: any) {
          errors++;
          this.log({
            jobId,
            sourceId: source.id,
            level: 'error',
            module: 'AutoImporter',
            message: `Ürün işleme hatası (${raw.title}): ${itemErr?.message || 'Bilinmeyen hata'}`,
          });
        }

        // Update live progress counters
        db.prepare(
          `UPDATE scraper_jobs SET processed_count = ?, imported_count = ?, updated_count = ?, quarantined_count = ?, error_count = ? WHERE id = ?`
        ).run(processed, imported, updated, quarantined, errors, jobId);
      }

      const now = Date.now();
      db.prepare(
        `UPDATE scraper_jobs SET status = 'completed', finished_at = ?, processed_count = ?, imported_count = ?, updated_count = ?, quarantined_count = ?, error_count = ? WHERE id = ?`
      ).run(now, processed, imported, updated, quarantined, errors, jobId);

      db.prepare(
        'UPDATE product_sources SET last_scan_at = ?, success_count = success_count + 1, updated_at = ? WHERE id = ?'
      ).run(now, now, source.id);

      this.log({
        jobId,
        sourceId: source.id,
        module: 'AutoImporter',
        message: `Tamamlandı: ${imported} yeni, ${updated} güncelleme, ${quarantined} karantina (${fetchRes.durationMs}ms)`,
      });
    } catch (err: any) {
      db.prepare(
        "UPDATE scraper_jobs SET status = 'failed', finished_at = ?, error_message = ? WHERE id = ?"
      ).run(Date.now(), err?.message || 'Beklenmeyen iş hatası', jobId);
      this.log({
        jobId,
        sourceId: source.id,
        level: 'error',
        module: 'JobQueue',
        message: err?.message || 'Beklenmeyen iş hatası',
      });
    } finally {
      this.activeControllers.delete(jobId);
    }
  }

  public pauseJob(jobId: string): boolean {
    const ctrl = this.activeControllers.get(jobId);
    if (!ctrl) return false;
    ctrl.paused = true;
    getDb().prepare("UPDATE scraper_jobs SET status = 'paused' WHERE id = ?").run(jobId);
    return true;
  }

  public resumeJob(jobId: string): boolean {
    const ctrl = this.activeControllers.get(jobId);
    if (!ctrl) return false;
    ctrl.paused = false;
    getDb().prepare("UPDATE scraper_jobs SET status = 'running' WHERE id = ?").run(jobId);
    return true;
  }

  public cancelJob(jobId: string): boolean {
    const ctrl = this.activeControllers.get(jobId);
    if (ctrl) {
      ctrl.cancelled = true;
      return true;
    }
    const res = getDb()
      .prepare("UPDATE scraper_jobs SET status = 'cancelled', finished_at = ? WHERE id = ? AND status IN ('queued','paused')")
      .run(Date.now(), jobId);
    return res.changes > 0;
  }

  public startScheduler(intervalMs = 60 * 60 * 1000): void {
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    this.schedulerTimer = setInterval(() => {
      const settings = this.getAutomationSettings();
      if (settings.autoPriceSyncEnabled) {
        this.enqueueSourceScan({ triggerType: 'scheduled' }).catch(() => {});
      }
    }, Math.max(60000, intervalMs));
    this.schedulerTimer.unref?.();
  }
}

export const scraperJobQueue = new ScraperJobQueue();
