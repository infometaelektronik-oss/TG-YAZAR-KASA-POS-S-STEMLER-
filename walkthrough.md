# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 11

TG Yazar Kasa POS platformunun arka uç API katmanı, uzaktan destek ajanı akışı, çok kiracılı veri izolasyonu, kurulum/yönetici kimlik doğrulaması, rol tabanlı yetki kontrolleri, dış ağ istekleri, Z-Raporu/terazi veri bütünlüğü, muhasebe/stok dışa aktarımları, Electron masaüstü pencere kuralları ve üçüncü parti paket bağımlılıkları denetlendi ve doğrulanan tüm bulgular giderildi.

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Remote Support Agent Auth | `server.ts` & `src/server/licensing/remoteControlService.ts` | 5077, 5118 | `/api/remote-agent/sync` and `/api/remote-agent/revoke` accepted unauthenticated payloads, allowing session spoofing or revocation. | High | Fixed | Required a 24+ char per-session token (`X-TG-Agent-Token`) stored as SHA-256 hash and encrypted via `encryptForTenant`, plus optional `X-TG-Agent-Key`, session code regex, and bounded expiry. |
| Outbound Target & Redirect Guard | `src/server/scraper/security.ts`, `connectors.ts`, `imageEngine.ts`, `updateManager.ts`, `remoteControlService.ts`, `server.ts` | 15, 36 | Outbound fetches followed HTTP redirects automatically without re-validating redirect destinations and missed hex IPv6-mapped/CGNAT addresses and control-server URL validation. | High | Fixed | Added `safeFetchNoSsrf` with manual redirect checking across hops, blocked hex IPv6-mapped (`::ffff:7f00:1`), CGNAT (`100.64.0.0/10`), and credentialed URLs, and validated control-server URLs with `validateAndSetControlServerUrlSetting`. |
| Vulnerable Spreadsheet Dependency | `src/components/inventory/InventoryScreen.tsx` & `package.json` | 2, 570, 594 | `xlsx@0.18.5` (with known prototype pollution and ReDoS advisories) parsed user-uploaded Excel files and built exports. | High | Fixed | Replaced `xlsx` with `read-excel-file/browser` and `write-excel-file/browser`, enforced a 5 MB upload ceiling, rejected legacy binary `.xls`, and mapped header names through a prototype-safe `Map`. |
| Post-Setup Privilege Escalation | `server.ts` | 388 | `POST /api/license/register` allowed creating extra primary-business `admin` accounts and overwriting `biz-default` metadata even after initial setup finished. | High | Fixed | Checked `hasAnyAdminUser(db)` prior to account creation, audited attempts (`LICENSE_POST_SETUP_REGISTER_BLOCKED`), and rejected post-setup requests with `409 Conflict`. |
| Permissive CORS Policy | `server.ts` | 200, 232 | Authenticated routes under `/api/admin-panel`, `/api/remote-agent`, `/api/license`, and `/api/auth` returned `Access-Control-Allow-Origin: *`. | High | Fixed | Replaced `*` with strict origin allowlist validation (`localhost`, `127.0.0.1`, matching `Host`, `APP_URL`, `ALLOWED_ORIGINS`) and `Vary: Origin`. |
| Missing RBAC on Sensitive Endpoints | `server.ts` | 2942, 3591, 3697, 4418, 4505, 4522 | Cashiers could call hardware config/uninstall, scale quick-price/PLU overrides, accounting exports, expense deletion, anomaly dismissal, and remote support controls. | High | Fixed | Added role/permission checks (`canAccessSettings`, `canEditPrice`, `canApproveRefundVoid`, `admin`/`accounting`/`branch_manager` guards) tailored per endpoint and action. |
| Cross-Tenant License Audit Leak | `server.ts` | 683 | `GET /api/license/audit` filtered licenses with `WHERE bound_business_id = ? OR status = 'active'`, exposing other tenants' active licenses. | Medium | Fixed | Restricted query strictly to `WHERE bound_business_id = ?`. |
| Cross-Tenant Record Overwrite | `server.ts` & `src/server/pos/salesService.ts` | 3509, 375 | `upsertScaleProfileHandler` and `saveZReportToDb` could overwrite records owned by another `business_id` on primary-key collision. | High | Fixed | Verified owner `business_id` prior to write (`403` / throw on mismatch) and added `WHERE business_id = excluded.business_id` to upsert clauses. |
| Admin Console Brute-Force & Auth Rate Limits | `src/server/licensing/adminLicenseConsole.ts` & `server.ts` | 120, 260 | `loginAdminConsole` lacked failed-attempt lockout and `/api/admin-panel/*`, `/api/licenses/validate`, and `/api/remote-agent/*` bypassed auth rate buckets. | Medium | Fixed | Added 5-attempt 15-minute `423 Locked` lockout in `loginAdminConsole` and added admin/license/remote-agent routes to `authRateBuckets`. |
| CSV Formula Injection | `src/server/pos/retailExtensionsService.ts` & `src/services/storageService.ts` | 125, 356 | Exported accounting and product CSV files wrote cells beginning with `=`, `+`, `-`, `@`, tab, or CR unescaped. | Medium | Fixed | Added `sanitizeCsvCell` / `safeCsvCell` to prefix formula starters with `'` and quote safely before export. |
| Desktop External Link Scheme Check | `electron/main.cjs` | 215 | `setWindowOpenHandler` passed any non-local URL directly to `shell.openExternal(url)`. | Low | Fixed | Parsed target URLs and restricted `shell.openExternal` strictly to `https:` and `http:` schemes. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Card & Payment Handling | `server.ts` & `src/server/security/cryptoEngine.ts` | `rejectRawCardPayload` blocks raw PAN, CVV, and Track2 fields on sales, sync, payment, and customer routes while permitting EAN-13 barcodes and IMEI numbers; webhook endpoints verify HMAC-SHA256 signatures and 5-minute replay windows. |
| Physical Tenant Isolation & Encryption | `src/server/security/tenantManager.ts` & `src/server/security/cryptoEngine.ts` | Isolated tenants use dedicated SQLite files (`ten_<hex>.db`) and HKDF-derived AES-256-GCM keys so backups and encrypted secrets cannot cross tenant boundaries. |
| Sale & Offline Sync Integrity | `src/server/pos/salesService.ts` & `server.ts` | Server recalculates totals, enforces positive quantities, role discount caps (`canDiscountMax`), catalog unit price protection (`canEditPrice`), and `tendered >= grandTotal`. |
| Local Hardware Bridge | `src/server/hardwareBridge.ts` | Permits POS LAN and loopback (`192.168.1.x`, `127.0.0.1`) hardware probing while blocking cloud metadata and unspecified/IPv6-mapped targets (`0.0.0.0`, `::`, `::ffff:169.254.169.254`, `100.100.100.200`, `fd00:ec2::254`). |
| Desktop Runtime & IPC | `electron/main.cjs` & `electron/preload.cjs` | Main `BrowserWindow` runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and signed Ed25519 + SHA-256 staged update verification. |

---

## PoC Verification

All checks below were executed cleanly via automated HTTP/unit test suites (`41 / 41` passing tests across backend security, licensing, POS transactions, hardware bridges, and scraper validation):

### 1. Remote Support Agent Impersonation & Session Hijack
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Session Authentication on Remote Agent Endpoints |
| Impact | High |
| Affected File | `server.ts:5077-5165` |
| Test Scenario | Unauthenticated `POST /api/remote-agent/sync` and `/revoke`, plus cross-session hijack attempt with wrong `X-TG-Agent-Token`. |

#### How It Was Fixed
Per-session agent tokens are generated at session creation (`POST /api/support/remote-session`), stored hashed (`agent_token_hash`) and encrypted per tenant (`agent_token_enc`), excluded from session API responses, and verified via timing-safe comparison on every sync/revoke request.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `POST /api/remote-agent/sync` arrives without `X-TG-Agent-Token` | Checked by `verifyRemoteAgentHeaders` (`server.ts:5054`) -> **Rejected HTTP 401** |
| 2 | Caller sends `wrongToken` in `X-TG-Agent-Token` for an active `TG-SUP-*` code | Verified by `verifyRemoteAgentToken` (`remoteControlService.ts:93`) against stored SHA-256 hash -> **Rejected HTTP 403** |
| 3 | Legitimate agent sends matching `X-TG-Agent-Token` for `sync` then `revoke` | Hash matches via `crypto.timingSafeEqual` -> **Handled Safely (HTTP 200)** |

#### Conclusion
**Fix Verified** - Neither external impersonation nor unauthorized session termination is possible without the per-session cryptographic token.

---

### 2. Outbound URL Redirects, Hex IPv6 Addresses, and Control Server Validation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Outbound Network Target Bypass via Redirects & Alternate IP Forms |
| Impact | High |
| Affected File | `src/server/scraper/security.ts` & `src/server/licensing/remoteControlService.ts:141` |
| Test Scenario | Supplying `::ffff:7f00:1`, `[::ffff:a9fe:a9fe]`, `100.100.100.200`, `https://user:pass@8.8.8.8/feed.json`, `https://169.254.169.254`, and an HTTP `302` redirect from `https://8.8.8.8/public-feed.json` to `http://169.254.169.254/latest/meta-data/`. |

#### How It Was Fixed
`isPrivateOrReservedIp` parses IPv4-mapped hex IPv6 segments and CGNAT blocks (`100.64.0.0/10`), `validateScraperSourceUrl` blocks credentialed URLs, `PUT /api/support/control-server` invokes `validateAndSetControlServerUrlSetting`, and `safeFetchNoSsrf` disables automatic redirects and validates each `Location` hop.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `PUT /api/support/control-server` receives `https://169.254.169.254` | Fails `validateScraperSourceUrl` check inside `validateAndSetControlServerUrlSetting` -> **Rejected HTTP 400** |
| 2 | `safeFetchNoSsrf` receives `302` with `Location: http://169.254.169.254/...` | `redirect: 'manual'` stops fetch (`fetchCount === 1`), inspects `Location` with `validateScraperSourceUrl` -> **Throws Security Error** |
| 3 | Hex IPv6-mapped metadata (`[::ffff:a9fe:a9fe]`) passed to `isPrivateOrReservedIp` | Normalized and converted to dotted IPv4 `169.254.169.254` -> **Returns `true` (Blocked)** |

#### Conclusion
**Fix Verified** - Internal, metadata, CGNAT, and redirect-chained targets cannot be reached by scraper, updater, or remote support outbound requests.

---

### 3. Privilege Escalation, Missing RBAC, and Permissive CORS Headers
#### Summary
| Field | Value |
|---|---|
| Issue Type | Post-Setup Admin Registration, Missing Route Permissions, and Wildcard CORS |
| Impact | High |
| Affected File | `server.ts:200, 384, 3591, 3697, 4418, 4505, 4522` |
| Test Scenario | Second `POST /api/license/register` after setup, cashier calls to `quick-price` / `control-server` / `accounting-export` / `anomalies`, and cross-origin request with `Origin: https://evil.example`. |

#### How It Was Fixed
Enforced `hasAnyAdminUser(db)` lock on `POST /api/license/register`, attached `requirePermission(...)` to hardware, scale programming, finance export, anomaly resolution, and support routes, and replaced `*` CORS headers with origin allowlist validation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/license/register` arrives after primary admin exists | `hasAnyAdminUser(db)` triggers audit log and returns `409 Conflict` -> **Blocked** |
| 2 | Cashier bearer token calls `/api/hardware/scales/quick-price`, `/api/support/control-server`, `/api/reports/accounting-export`, `/api/security/anomalies/:id` | `requirePermission` middleware rejects insufficient permissions -> **Rejected HTTP 403** |
| 3 | Request to `/api/auth/status` includes `Origin: https://evil.example` | `isAllowedCorsOrigin` returns `null`; no `Access-Control-Allow-Origin` emitted -> **Blocked by CORS Policy** |

#### Conclusion
**Fix Verified** - Post-setup admin injection, low-privilege administrative mutations, and cross-origin browser token theft surfaces are sealed.

---

### 4. Cross-Tenant Leakage & Overwrites, CSV Injection, and Dependency Remediation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Tenant Scope Bugs, Formula Escaping, and Vulnerable `xlsx` Package |
| Impact | High / Medium |
| Affected File | `server.ts:677, 3509`, `src/server/pos/salesService.ts:375`, `src/server/pos/retailExtensionsService.ts`, `src/components/inventory/InventoryScreen.tsx` |
| Test Scenario | `GET /api/license/audit` with foreign active licenses, `PUT /api/hardware/scales/scl-foreign-999`, `saveZReportToDb` with foreign ID `zr-foreign-1`, expense title `=CMD("calc")` in CSV export, and `npm audit --omit=dev --audit-level=high`. |

#### How It Was Fixed
Removed global `status = 'active'` leak from `/api/license/audit`, verified `business_id` ownership prior to scale profile and Z-Report upserts, prefixed leading formula triggers (`=`, `+`, `-`, `@`, tab, CR) with `'`, and removed `xlsx@0.18.5` in favor of `read-excel-file` + `write-excel-file`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Admin for `biz-default` calls `GET /api/license/audit` | Query returns strictly `bound_business_id = 'biz-default'` -> **Zero Foreign Exposure** |
| 2 | Tenant A attempts `PUT /api/hardware/scales/scl-foreign-999` or `saveZReportToDb` on `zr-foreign-1` | Owner check detects `biz-other !== biz-default` -> **Rejected (`403` / Exception)** |
| 3 | `buildAccountingExport('biz-default', 'csv')` exports `=CMD("calc")` | `sanitizeCsvCell` neutralizes cell as `"'=CMD(\"calc\")"` -> **Formula Execution Prevented** |
| 4 | `npm audit --omit=dev --audit-level=high` runs after uninstalling `xlsx` | Dependency tree reports **0 High / Critical vulnerabilities** |

#### Conclusion
**Fix Verified** - Multi-tenant isolation, spreadsheet exports, and third-party Excel processing pass full verification cleanly.
