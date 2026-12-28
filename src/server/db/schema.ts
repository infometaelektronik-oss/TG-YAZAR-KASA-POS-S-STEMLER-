import fs from 'node:fs';
import { getDb, getDbPath, runInTransaction } from './connection.ts';
import { createDatabaseBackup } from './backup.ts';

export const SCHEMA_VERSION = 9;

function ensureColumn(table: string, column: string, definition: string): void {
  const db = getDb();
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function initializeDatabaseSchema(): void {
  const db = getDb();
  const dbPath = getDbPath();

  // Check if an existing database on disk needs migration -> automatic safety backup first
  let currentVersion = 0;
  try {
    const row = db
      .prepare('SELECT MAX(version) as v FROM schema_migrations')
      .get() as { v: number | null } | undefined;
    currentVersion = row?.v || 0;
  } catch {
    currentVersion = 0;
  }

  if (currentVersion > 0 && currentVersion < SCHEMA_VERSION && dbPath !== ':memory:' && fs.existsSync(dbPath)) {
    try {
      createDatabaseBackup('pre_migration');
    } catch {
      // do not block boot if backup path wasn't ready
    }
  }

  runInTransaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );

      -- 1. Businesses & Sector Profiles (Multi-Tenant + Multi-Sector Core)
      CREATE TABLE IF NOT EXISTS businesses (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        tax_number TEXT,
        phone TEXT,
        address TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_profiles (
        business_id TEXT PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
        primary_sector TEXT NOT NULL DEFAULT 'market',
        secondary_sectors_json TEXT NOT NULL DEFAULT '[]',
        hybrid_mode INTEGER NOT NULL DEFAULT 0,
        is_setup_complete INTEGER NOT NULL DEFAULT 0,
        theme TEXT NOT NULL DEFAULT 'dark',
        enabled_modules_json TEXT NOT NULL DEFAULT '[]',
        menu_order_json TEXT NOT NULL DEFAULT '[]',
        hidden_menus_json TEXT NOT NULL DEFAULT '[]',
        setup_answers_json TEXT NOT NULL DEFAULT '{}',
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_sectors (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        sector_key TEXT NOT NULL,
        is_primary INTEGER NOT NULL DEFAULT 0,
        custom_config_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        UNIQUE(business_id, sector_key)
      );

      -- 2. RBAC Users, Roles & Immutable Audit Trail
      CREATE TABLE IF NOT EXISTS roles_permissions (
        role_key TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        permissions_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        branch_id TEXT DEFAULT 'br-main',
        username TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'cashier',
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        permissions_override_json TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_login_at INTEGER,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER,
        session_version INTEGER NOT NULL DEFAULT 1,
        mfa_enabled INTEGER NOT NULL DEFAULT 0,
        totp_secret_enc TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS revoked_tokens (
        jti TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens(expires_at);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        user_id TEXT,
        username TEXT,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        details_json TEXT,
        ip_address TEXT,
        severity TEXT NOT NULL DEFAULT 'info',
        prev_hash TEXT,
        entry_hash TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

      -- 3. Core POS & Scraper Product Categories
      CREATE TABLE IF NOT EXISTS product_categories (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        sector_key TEXT NOT NULL DEFAULT 'market',
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        parent_id TEXT REFERENCES product_categories(id) ON DELETE SET NULL,
        pos_category_key TEXT NOT NULL DEFAULT 'KARMA',
        synonyms_json TEXT NOT NULL DEFAULT '[]',
        is_root INTEGER NOT NULL DEFAULT 1,
        is_approved INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );

      -- 4. Master Products Catalog (POS + Multi-Sector Enriched Fields)
      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        sector_key TEXT NOT NULL DEFAULT 'market',
        barcode TEXT NOT NULL,
        plu_code TEXT,
        manufacturer_code TEXT,
        name TEXT NOT NULL,
        normalized_name TEXT NOT NULL,
        brand TEXT,
        model TEXT,
        description TEXT,
        category_id TEXT REFERENCES product_categories(id) ON DELETE SET NULL,
        category_name TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT 'piece',
        weight_value REAL,
        weight_unit TEXT,
        package_count INTEGER DEFAULT 1,
        price REAL NOT NULL DEFAULT 0,
        cost_price REAL NOT NULL DEFAULT 0,
        vat_rate INTEGER NOT NULL DEFAULT 10,
        stock REAL NOT NULL DEFAULT 0,
        min_stock_alert REAL NOT NULL DEFAULT 5,
        expiry_date TEXT,
        is_weighable INTEGER NOT NULL DEFAULT 0,
        has_serial_imei INTEGER NOT NULL DEFAULT 0,
        has_lot_tracking INTEGER NOT NULL DEFAULT 0,
        attributes_json TEXT NOT NULL DEFAULT '{}',
        unit_conversions_json TEXT NOT NULL DEFAULT '{}',
        favorite INTEGER NOT NULL DEFAULT 1,
        emoji TEXT,
        image TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        confidence_score REAL DEFAULT 100,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      -- 5. Product Sources (Adapters & Feeds)
      CREATE TABLE IF NOT EXISTS product_sources (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        sector_key TEXT NOT NULL DEFAULT 'market',
        name TEXT NOT NULL,
        base_url TEXT NOT NULL,
        source_type TEXT NOT NULL,
        adapter_kind TEXT NOT NULL,
        rate_limit_rpm INTEGER NOT NULL DEFAULT 30,
        timeout_ms INTEGER NOT NULL DEFAULT 8000,
        retry_limit INTEGER NOT NULL DEFAULT 2,
        permission_status TEXT NOT NULL DEFAULT 'permitted',
        is_active INTEGER NOT NULL DEFAULT 1,
        robots_respected INTEGER NOT NULL DEFAULT 1,
        last_scan_at INTEGER,
        success_count INTEGER NOT NULL DEFAULT 0,
        error_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      -- 6. Multi-Barcode / GTIN / UPC Registry
      CREATE TABLE IF NOT EXISTS product_barcodes (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        barcode TEXT NOT NULL UNIQUE,
        barcode_type TEXT NOT NULL DEFAULT 'EAN13',
        is_primary INTEGER NOT NULL DEFAULT 1,
        is_verified INTEGER NOT NULL DEFAULT 1,
        source_id TEXT REFERENCES product_sources(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL
      );

      -- 7. Product Images & Deduplicated Assets
      CREATE TABLE IF NOT EXISTS product_images (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        image_url TEXT NOT NULL,
        local_path TEXT,
        sha256_hash TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        mime_type TEXT,
        license_type TEXT NOT NULL DEFAULT 'permitted_feed',
        source_domain TEXT,
        acquired_at INTEGER,
        license_verified INTEGER NOT NULL DEFAULT 1,
        match_confidence REAL DEFAULT 100,
        verification_status TEXT NOT NULL DEFAULT 'approved',
        approved_by TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        user_selected_locked INTEGER NOT NULL DEFAULT 0,
        source_id TEXT REFERENCES product_sources(id) ON DELETE SET NULL,
        is_primary INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'active',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_product_images_hash ON product_images(sha256_hash);

      -- 8. Attributes, Variants, Serials/IMEI, Lot/Batches
      CREATE TABLE IF NOT EXISTS product_attributes (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        attr_key TEXT NOT NULL,
        attr_value TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS product_variants (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        variant_name TEXT NOT NULL,
        variant_value TEXT NOT NULL,
        sku TEXT,
        barcode TEXT,
        stock REAL NOT NULL DEFAULT 0,
        price_delta REAL NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS product_serials_imei (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        serial_or_imei TEXT NOT NULL,
        warranty_months INTEGER NOT NULL DEFAULT 24,
        warranty_end_at INTEGER,
        status TEXT NOT NULL DEFAULT 'in_stock', -- 'in_stock' | 'sold' | 'service' | 'returned'
        sale_id TEXT,
        notes TEXT,
        created_at INTEGER NOT NULL,
        UNIQUE(business_id, serial_or_imei)
      );

      CREATE TABLE IF NOT EXISTS product_batches (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        lot_no TEXT NOT NULL,
        expiry_date TEXT,
        quantity REAL NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      -- 9. Pricing & Supplier Intelligence
      CREATE TABLE IF NOT EXISTS price_history (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        price_type TEXT NOT NULL,
        old_price REAL,
        new_price REAL NOT NULL,
        currency TEXT NOT NULL DEFAULT 'TRY',
        source_id TEXT REFERENCES product_sources(id) ON DELETE SET NULL,
        recorded_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS supplier_prices (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        source_id TEXT NOT NULL REFERENCES product_sources(id) ON DELETE CASCADE,
        source_product_id TEXT NOT NULL,
        source_url TEXT NOT NULL,
        competitor_price REAL,
        web_price REAL,
        supplier_cost_price REAL,
        pos_cost_price REAL,
        pos_sale_price REAL,
        recommended_price REAL,
        discounted_price REAL,
        campaign_price REAL,
        vat_rate INTEGER,
        currency TEXT NOT NULL DEFAULT 'TRY',
        in_stock INTEGER NOT NULL DEFAULT 1,
        stock_label TEXT,
        last_checked_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(source_id, source_product_id)
      );

      -- 10. Branches, Warehouses, Stock Movements
      CREATE TABLE IF NOT EXISTS branches (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        address TEXT,
        phone TEXT,
        is_main INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS warehouses (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS warehouse_stocks (
        warehouse_id TEXT NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        quantity REAL NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (warehouse_id, product_id)
      );

      CREATE TABLE IF NOT EXISTS stock_movements (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        warehouse_id TEXT,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        movement_type TEXT NOT NULL, -- 'sale' | 'refund' | 'purchase' | 'transfer_in' | 'transfer_out' | 'count_adjust' | 'waste'
        quantity_delta REAL NOT NULL,
        reference_id TEXT,
        note TEXT,
        user_id TEXT,
        created_at INTEGER NOT NULL
      );

      -- 11. Shifts, Atomic Sales, Customers, Cash Drawer, Z-Reports
      CREATE TABLE IF NOT EXISTS cash_shifts (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        branch_id TEXT NOT NULL DEFAULT 'br-main',
        cashier_id TEXT,
        cashier_name TEXT NOT NULL,
        opening_float REAL NOT NULL DEFAULT 0,
        closing_counted REAL,
        expected_cash REAL,
        discrepancy REAL,
        status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'closed'
        opened_at INTEGER NOT NULL,
        closed_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        name TEXT NOT NULL,
        phone TEXT,
        address TEXT,
        balance REAL NOT NULL DEFAULT 0,
        credit_limit REAL NOT NULL DEFAULT 1500,
        loyalty_points REAL NOT NULL DEFAULT 0,
        notes TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS customer_transactions (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        tx_type TEXT NOT NULL, -- 'credit_sale' | 'payment' | 'adjustment' | 'points_earn' | 'points_redeem'
        amount REAL NOT NULL,
        balance_after REAL NOT NULL,
        note TEXT,
        sale_id TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sales (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        branch_id TEXT NOT NULL DEFAULT 'br-main',
        shift_id TEXT,
        receipt_no TEXT NOT NULL,
        customer_id TEXT,
        cashier TEXT NOT NULL,
        subtotal REAL NOT NULL,
        vat_total REAL NOT NULL,
        vat_breakdown_json TEXT NOT NULL,
        discount_total REAL NOT NULL DEFAULT 0,
        grand_total REAL NOT NULL,
        cash_tendered REAL DEFAULT 0,
        change_due REAL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'completed',
        idempotency_key TEXT UNIQUE,
        sync_status TEXT NOT NULL DEFAULT 'synced',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at DESC);

      CREATE TABLE IF NOT EXISTS sale_items (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL,
        barcode TEXT NOT NULL,
        product_name TEXT NOT NULL,
        unit TEXT NOT NULL,
        unit_price REAL NOT NULL,
        cost_price REAL NOT NULL DEFAULT 0,
        quantity REAL NOT NULL,
        vat_rate INTEGER NOT NULL,
        discount_percent REAL NOT NULL DEFAULT 0,
        total REAL NOT NULL,
        serial_or_imei TEXT,
        variant_label TEXT
      );

      CREATE TABLE IF NOT EXISTS sale_payments (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        method TEXT NOT NULL,
        amount REAL NOT NULL,
        reference TEXT
      );

      CREATE TABLE IF NOT EXISTS cash_movements (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        shift_id TEXT,
        type TEXT NOT NULL, -- 'cash_in' | 'cash_out'
        amount REAL NOT NULL,
        reason TEXT NOT NULL,
        cashier TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS z_reports (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        report_number INTEGER NOT NULL,
        start_time INTEGER NOT NULL,
        end_time INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        cashier TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      -- 12. Suppliers, Purchase Orders, Campaigns, E-Invoice Drafts, Webhooks, Notifications
      CREATE TABLE IF NOT EXISTS suppliers (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        name TEXT NOT NULL,
        contact_name TEXT,
        phone TEXT,
        email TEXT,
        tax_number TEXT,
        balance REAL NOT NULL DEFAULT 0,
        notes TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS purchase_orders (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
        warehouse_id TEXT DEFAULT 'wh-main',
        order_no TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft', -- 'draft' | 'ordered' | 'received' | 'cancelled'
        total_amount REAL NOT NULL DEFAULT 0,
        notes TEXT,
        created_at INTEGER NOT NULL,
        received_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS purchase_order_items (
        id TEXT PRIMARY KEY,
        po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        quantity REAL NOT NULL,
        unit_cost REAL NOT NULL,
        line_total REAL NOT NULL
      );

      CREATE TABLE IF NOT EXISTS campaigns (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        name TEXT NOT NULL,
        campaign_type TEXT NOT NULL, -- 'percent_discount' | 'buy_x_pay_y' | 'category_discount' | 'fixed_bundle'
        target_category TEXT,
        discount_percent REAL DEFAULT 0,
        min_margin_percent REAL DEFAULT 10,
        is_active INTEGER NOT NULL DEFAULT 1,
        starts_at INTEGER,
        ends_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS einvoice_queue (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        sale_id TEXT REFERENCES sales(id) ON DELETE SET NULL,
        doc_type TEXT NOT NULL DEFAULT 'e_arsiv', -- 'e_fatura' | 'e_arsiv'
        recipient_title TEXT NOT NULL,
        recipient_vkn TEXT,
        grand_total REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft_pending_integrator', -- never fakes GİB submission!
        integrator_name TEXT,
        note TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS webhooks (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        name TEXT NOT NULL,
        target_url TEXT NOT NULL,
        event_type TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_status TEXT,
        last_triggered_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        severity TEXT NOT NULL DEFAULT 'info', -- 'info' | 'warning' | 'critical'
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS offline_sync_log (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        idempotency_key TEXT NOT NULL UNIQUE,
        entity_type TEXT NOT NULL,
        status TEXT NOT NULL,
        detail TEXT,
        synced_at INTEGER NOT NULL
      );

      -- 13. Scraper Queue, Logs, Matches, Quarantine & Settings
      CREATE TABLE IF NOT EXISTS scraper_jobs (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        source_id TEXT REFERENCES product_sources(id) ON DELETE SET NULL,
        trigger_type TEXT NOT NULL DEFAULT 'manual',
        scan_mode TEXT NOT NULL DEFAULT 'full',
        sector_key TEXT,
        status TEXT NOT NULL DEFAULT 'queued',
        total_found INTEGER NOT NULL DEFAULT 0,
        processed_count INTEGER NOT NULL DEFAULT 0,
        imported_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0,
        quarantined_count INTEGER NOT NULL DEFAULT 0,
        duplicate_count INTEGER NOT NULL DEFAULT 0,
        error_count INTEGER NOT NULL DEFAULT 0,
        started_at INTEGER,
        finished_at INTEGER,
        error_message TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scraper_logs (
        id TEXT PRIMARY KEY,
        job_id TEXT REFERENCES scraper_jobs(id) ON DELETE SET NULL,
        source_id TEXT REFERENCES product_sources(id) ON DELETE SET NULL,
        level TEXT NOT NULL DEFAULT 'info',
        module TEXT NOT NULL,
        message TEXT NOT NULL,
        details_json TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scraper_logs_created_at ON scraper_logs(created_at DESC);

      CREATE TABLE IF NOT EXISTS product_matches (
        id TEXT PRIMARY KEY,
        job_id TEXT REFERENCES scraper_jobs(id) ON DELETE SET NULL,
        source_id TEXT REFERENCES product_sources(id) ON DELETE SET NULL,
        source_product_id TEXT NOT NULL,
        raw_title TEXT NOT NULL,
        raw_barcode TEXT,
        matched_product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
        action TEXT NOT NULL,
        confidence_score REAL NOT NULL,
        layer_scores_json TEXT NOT NULL,
        decision_reason TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS product_quarantine (
        id TEXT PRIMARY KEY,
        job_id TEXT REFERENCES scraper_jobs(id) ON DELETE SET NULL,
        source_id TEXT REFERENCES product_sources(id) ON DELETE SET NULL,
        source_product_id TEXT NOT NULL,
        source_url TEXT NOT NULL,
        raw_payload_json TEXT NOT NULL,
        raw_title TEXT NOT NULL,
        raw_barcode TEXT,
        conflict_reason TEXT NOT NULL,
        confidence_score REAL NOT NULL,
        suggested_product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        resolved_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS automation_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hardware_configs (
        key TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        config_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hardware_devices (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        device_id TEXT NOT NULL,
        category TEXT NOT NULL,
        brand TEXT NOT NULL,
        model TEXT NOT NULL,
        protocol TEXT NOT NULL,
        connection_type TEXT NOT NULL,
        port_or_address TEXT NOT NULL,
        tcp_port INTEGER,
        baud_rate INTEGER,
        usb_vid TEXT,
        usb_pid TEXT,
        driver_package TEXT NOT NULL,
        driver_version TEXT NOT NULL,
        driver_profile_json TEXT NOT NULL DEFAULT '{}',
        detection_source TEXT NOT NULL DEFAULT 'auto_scan',
        connection_status TEXT NOT NULL DEFAULT 'driver_ready',
        is_default INTEGER NOT NULL DEFAULT 1,
        installed_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_hardware_devices_biz ON hardware_devices(business_id, category);

      -- 14. PCI-DSS Tokenized Payment Records & Webhook Replay Guard
      CREATE TABLE IF NOT EXISTS payment_transactions (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        sale_id TEXT REFERENCES sales(id) ON DELETE SET NULL,
        provider TEXT NOT NULL,
        external_tx_id TEXT NOT NULL,
        payment_token TEXT NOT NULL,
        masked_card TEXT,
        amount REAL NOT NULL,
        currency TEXT NOT NULL DEFAULT 'TRY',
        status TEXT NOT NULL DEFAULT 'authorized',
        idempotency_key TEXT UNIQUE,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_payment_tx_business ON payment_transactions(business_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS webhook_events (
        event_id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        provider TEXT NOT NULL,
        event_type TEXT NOT NULL,
        signature_valid INTEGER NOT NULL DEFAULT 1,
        received_at INTEGER NOT NULL
      );

      -- 15. Local Software Licensing & User Binding Registry
      CREATE TABLE IF NOT EXISTS licenses (
        id TEXT PRIMARY KEY,
        key_hash TEXT NOT NULL UNIQUE,
        key_hint TEXT NOT NULL,
        plan TEXT NOT NULL DEFAULT 'ENTERPRISE_22',
        status TEXT NOT NULL DEFAULT 'available',
        bound_user_id TEXT,
        bound_username TEXT,
        bound_business_id TEXT,
        machine_fingerprint TEXT,
        max_activations INTEGER NOT NULL DEFAULT 1,
        activation_count INTEGER NOT NULL DEFAULT 0,
        activated_at INTEGER,
        expires_at INTEGER,
        last_verified_at INTEGER,
        notes TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_licenses_status ON licenses(status);
      CREATE INDEX IF NOT EXISTS idx_licenses_bound_user ON licenses(bound_user_id, bound_business_id);

      -- 16. Expenses, Digital QR Receipts, Online Orders, Anomalies, Scale PLU Sync & Admin Console
      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        branch_id TEXT NOT NULL DEFAULT 'br-main',
        category TEXT NOT NULL DEFAULT 'Genel Gider',
        title TEXT NOT NULL,
        amount REAL NOT NULL,
        vat_rate INTEGER NOT NULL DEFAULT 20,
        payment_method TEXT NOT NULL DEFAULT 'cash',
        supplier_name TEXT,
        invoice_no TEXT,
        expense_date TEXT NOT NULL,
        notes TEXT,
        created_by TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_expenses_business_date ON expenses(business_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS digital_receipts (
        token TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        sale_id TEXT NOT NULL,
        receipt_no TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_digital_receipts_sale ON digital_receipts(sale_id);

      CREATE TABLE IF NOT EXISTS online_orders (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        platform TEXT NOT NULL,
        external_order_id TEXT NOT NULL,
        customer_name TEXT,
        customer_phone TEXT,
        customer_address TEXT,
        items_json TEXT NOT NULL,
        grand_total REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'received',
        deducted_stock INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(business_id, platform, external_order_id)
      );
      CREATE INDEX IF NOT EXISTS idx_online_orders_business ON online_orders(business_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS anomaly_events (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        user_id TEXT,
        username TEXT,
        event_type TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'warning',
        amount REAL NOT NULL DEFAULT 0,
        reference_id TEXT,
        frame_snapshot_ref TEXT,
        details_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'open',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_anomaly_events_business ON anomaly_events(business_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS scale_plu_profiles (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        name TEXT NOT NULL,
        brand TEXT NOT NULL,
        model TEXT NOT NULL,
        connection_type TEXT NOT NULL DEFAULT 'ethernet_tcp',
        ip_address TEXT NOT NULL DEFAULT '192.168.1.50',
        tcp_port INTEGER NOT NULL DEFAULT 4001,
        serial_port TEXT,
        baud_rate INTEGER NOT NULL DEFAULT 9600,
        bluetooth_address TEXT,
        protocol TEXT NOT NULL DEFAULT 'ACLAS',
        settings_json TEXT NOT NULL DEFAULT '{}',
        programmed_items_count INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_synced_at INTEGER,
        last_status TEXT,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scale_plu_profiles_biz ON scale_plu_profiles(business_id);

      CREATE TABLE IF NOT EXISTS scale_hotkey_assignments (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        scale_id TEXT NOT NULL,
        key_number INTEGER NOT NULL,
        product_id TEXT NOT NULL,
        plu_code TEXT NOT NULL,
        label_override TEXT,
        updated_at INTEGER NOT NULL,
        UNIQUE(scale_id, key_number)
      );
      CREATE INDEX IF NOT EXISTS idx_scale_hotkeys_scale ON scale_hotkey_assignments(scale_id, key_number);

      CREATE TABLE IF NOT EXISTS scale_plu_sync_logs (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        scale_id TEXT NOT NULL,
        scale_name TEXT NOT NULL,
        transport TEXT NOT NULL DEFAULT 'ethernet_tcp',
        action_type TEXT NOT NULL DEFAULT 'sync_plu',
        item_count INTEGER NOT NULL DEFAULT 0,
        bytes_sent INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 1,
        error_message TEXT,
        recovery_hint TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scale_plu_sync_logs_biz ON scale_plu_sync_logs(business_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS whatsapp_outbox (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        customer_id TEXT NOT NULL,
        phone TEXT NOT NULL,
        template_type TEXT NOT NULL,
        message_body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        sent_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_panel_credentials (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        totp_secret_enc TEXT,
        totp_enabled INTEGER NOT NULL DEFAULT 0,
        session_version INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS license_device_bindings (
        id TEXT PRIMARY KEY,
        license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
        machine_fingerprint TEXT NOT NULL,
        device_name TEXT,
        os_platform TEXT,
        os_arch TEXT,
        last_seen_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(license_id, machine_fingerprint)
      );

      CREATE TABLE IF NOT EXISTS remote_support_sessions (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        session_code TEXT NOT NULL UNIQUE,
        scope TEXT NOT NULL DEFAULT 'read_diagnostics',
        granted_by TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        expires_at INTEGER NOT NULL,
        revoked_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS remote_support_nodes (
        session_code TEXT PRIMARY KEY,
        business_id TEXT NOT NULL DEFAULT 'biz-default',
        license_key_hint TEXT,
        customer_name TEXT,
        business_name TEXT,
        machine_fingerprint TEXT,
        os_platform TEXT,
        os_arch TEXT,
        distro_name TEXT,
        app_version TEXT,
        runtime_strategy TEXT,
        scope TEXT NOT NULL DEFAULT 'read_diagnostics',
        status TEXT NOT NULL DEFAULT 'active',
        expires_at INTEGER NOT NULL,
        diagnostics_json TEXT NOT NULL DEFAULT '{}',
        last_heartbeat_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS remote_support_commands (
        id TEXT PRIMARY KEY,
        session_code TEXT NOT NULL,
        command_type TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        issued_by TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        result_json TEXT,
        error_message TEXT,
        created_at INTEGER NOT NULL,
        executed_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_remote_support_cmds_session ON remote_support_commands(session_code, status, created_at);
    `);

    // Upgrade pre-existing tables safely if booted from an older schema version
    ensureColumn('product_categories', 'business_id', "TEXT NOT NULL DEFAULT 'biz-default'");
    ensureColumn('product_categories', 'sector_key', "TEXT NOT NULL DEFAULT 'market'");

    ensureColumn('products', 'business_id', "TEXT NOT NULL DEFAULT 'biz-default'");
    ensureColumn('products', 'sector_key', "TEXT NOT NULL DEFAULT 'market'");
    ensureColumn('products', 'manufacturer_code', 'TEXT');
    ensureColumn('products', 'has_serial_imei', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('products', 'has_lot_tracking', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('products', 'attributes_json', "TEXT NOT NULL DEFAULT '{}'");
    ensureColumn('products', 'unit_conversions_json', "TEXT NOT NULL DEFAULT '{}'");

    ensureColumn('product_sources', 'business_id', "TEXT NOT NULL DEFAULT 'biz-default'");
    ensureColumn('product_sources', 'sector_key', "TEXT NOT NULL DEFAULT 'market'");
    ensureColumn('product_sources', 'source_door', "TEXT NOT NULL DEFAULT 'sector_web'");
    ensureColumn('product_sources', 'crawl_config_json', "TEXT NOT NULL DEFAULT '{}'");

    ensureColumn('supplier_prices', 'list_price', 'REAL');
    ensureColumn('supplier_prices', 'unit_measure_price', 'REAL');
    ensureColumn('supplier_prices', 'source_name', 'TEXT');
    ensureColumn('supplier_prices', 'price_status', "TEXT NOT NULL DEFAULT 'verified'");
    ensureColumn('supplier_prices', 'anomaly_reason', 'TEXT');

    ensureColumn('product_images', 'source_domain', 'TEXT');
    ensureColumn('product_images', 'acquired_at', 'INTEGER');
    ensureColumn('product_images', 'license_verified', 'INTEGER NOT NULL DEFAULT 1');
    ensureColumn('product_images', 'match_confidence', 'REAL DEFAULT 100');
    ensureColumn('product_images', 'verification_status', "TEXT NOT NULL DEFAULT 'approved'");
    ensureColumn('product_images', 'approved_by', 'TEXT');
    ensureColumn('product_images', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('product_images', 'user_selected_locked', 'INTEGER NOT NULL DEFAULT 0');

    ensureColumn('product_variants', 'stock', 'REAL NOT NULL DEFAULT 0');
    ensureColumn('scraper_jobs', 'business_id', "TEXT NOT NULL DEFAULT 'biz-default'");
    ensureColumn('scraper_jobs', 'scan_mode', "TEXT NOT NULL DEFAULT 'full'");
    ensureColumn('scraper_jobs', 'sector_key', 'TEXT');

    ensureColumn('users', 'locked_until', 'INTEGER');
    ensureColumn('users', 'session_version', 'INTEGER NOT NULL DEFAULT 1');
    ensureColumn('users', 'mfa_enabled', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('users', 'totp_secret_enc', 'TEXT');
    ensureColumn('users', 'license_id', 'TEXT');

    ensureColumn('licenses', 'customer_name', 'TEXT');
    ensureColumn('licenses', 'contact_phone', 'TEXT');
    ensureColumn('licenses', 'contact_email', 'TEXT');
    ensureColumn('licenses', 'bound_platform', 'TEXT');
    ensureColumn('licenses', 'suspended_reason', 'TEXT');

    ensureColumn('customers', 'whatsapp_opt_in', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('customers', 'whatsapp_opt_in_at', 'INTEGER');

    ensureColumn('audit_logs', 'severity', "TEXT NOT NULL DEFAULT 'info'");
    ensureColumn('audit_logs', 'prev_hash', 'TEXT');
    ensureColumn('audit_logs', 'entry_hash', 'TEXT');
    ensureColumn('hardware_configs', 'business_id', "TEXT NOT NULL DEFAULT 'biz-default'");

    ensureColumn('scale_plu_profiles', 'connection_type', "TEXT NOT NULL DEFAULT 'ethernet_tcp'");
    ensureColumn('scale_plu_profiles', 'serial_port', 'TEXT');
    ensureColumn('scale_plu_profiles', 'baud_rate', 'INTEGER NOT NULL DEFAULT 9600');
    ensureColumn('scale_plu_profiles', 'bluetooth_address', 'TEXT');
    ensureColumn('scale_plu_profiles', 'settings_json', "TEXT NOT NULL DEFAULT '{}'");
    ensureColumn('scale_plu_profiles', 'programmed_items_count', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('scale_plu_sync_logs', 'transport', "TEXT NOT NULL DEFAULT 'ethernet_tcp'");
    ensureColumn('scale_plu_sync_logs', 'action_type', "TEXT NOT NULL DEFAULT 'sync_plu'");
    ensureColumn('scale_plu_sync_logs', 'bytes_sent', 'INTEGER NOT NULL DEFAULT 0');

    ensureColumn('remote_support_sessions', 'agent_token_hash', 'TEXT');
    ensureColumn('remote_support_sessions', 'agent_token_enc', 'TEXT');
    ensureColumn('remote_support_nodes', 'agent_token_hash', 'TEXT');

    // Create indexes AFTER ensureColumn guarantees columns exist on older DBs!
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
      CREATE INDEX IF NOT EXISTS idx_products_normalized_name ON products(normalized_name);
      CREATE INDEX IF NOT EXISTS idx_products_category_name ON products(category_name);
      CREATE INDEX IF NOT EXISTS idx_products_business_sector ON products(business_id, sector_key);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_business_chain ON audit_logs(business_id, created_at ASC);
    `);

    const row = db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get(SCHEMA_VERSION);
    if (!row) {
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        SCHEMA_VERSION,
        Date.now()
      );
    }
  });
}
