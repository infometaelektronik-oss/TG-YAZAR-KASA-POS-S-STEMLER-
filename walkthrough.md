# Security Summary

TG Yazar Kasa POS platformunun ödeme/kredi kartı akışı, satış ve offline senkronizasyon bütünlüğü, çok kiracılı (multi-tenant) veri izolasyonu, akıllı ürün yakalayıcı (Smart Scraper), yerel donanım köprüsü, yapay zekâ asistanı ve istemci/paket bağımlılıkları uçtan uca denetlendi.

## 1. Kredi Kartı ve Ödeme Akışı
- **Kart Verisi Toplamama Tasarımı:** Uygulama ön yüzünde hiçbir ham kart numarası (PAN), CVV/CVC, son kullanma tarihi veya manyetik şerit giriş alanı bulunmaz. Kartlı tahsilatlar fiziksel POS/ÖKC terminali veya dış ödeme sağlayıcı referansı (`iyzico`, `paytr`, `pos_terminal`) üzerinden işlenir.
- **Sunucu Koruma Filtresi:** Satış, senkronizasyon, ödeme ve müşteri uç noktalarından önce çalışan koruma katmanı (`rejectRawCardPayload`), kart anahtarları (`cardNumber`, `cvv`, `track2`), manyetik şerit verisi ve Luhn doğrulamalı 13–19 haneli kart dizilerini yakalayıp engellerken Türk EAN-13 barkodları ile 15 haneli IMEI numaralarına sorunsuz izin verir.
- **Tarayıcı ve Log Koruması:** Sunucu yanıtlarında `Permissions-Policy: payment=()`, `X-Content-Type-Options: nosniff` ve `Referrer-Policy: strict-origin-when-cross-origin` başlıkları gönderilir; hata günlüklerinde hassas alanlar maskelenir.
- **Ödeme Webhook Doğrulaması:** `/api/payments/webhook/:provider` uç noktası `WEBHOOK_SIGNING_SECRET` ile HMAC imza ve 5 dakikalık zaman penceresi kontrolü yapar; tekrarlanan olayları `webhook_events` tablosunda engeller.
- **Güçlendirilen Alanlar:** Tokenize ödeme kaydı (`/api/payments/tokenize-record`) ve e-Fatura taslak kuyruğunda (`/api/einvoice/queue`) belirtilen `saleId` değerinin aktif işletmeye ait olup olmadığı sunucuda doğrulanır ve tekillik (`idempotency_key`) anahtarları işletme kimliğine göre kapsamlandırılır.

## 2. Satış, İndirim, İade ve Çevrimdışı Senkronizasyon Bütünlüğü
- **Sunucu Tarafı Fiyat, Adet ve Ödeme Doğrulaması:** Hem anlık satış (`/api/sales/complete`) hem de çevrimdışı kuyruk aktarımı (`/api/sync/push`) için ortak doğrulama katmanı eklendi.
  - Adetler yalnızca pozitif ve sonlu olabilir; indirim yüzdeleri `%0–%100` ve kullanıcının rol limitiyle (`canDiscountMax`) sınırlıdır.
  - Tamamlanan satışlarda satır fiyatları negatif olamaz, toplam ödeme tutarı fiş genel toplamının altına düşemez ve satır/genel toplam matematiği sunucuda yeniden doğrulanır.
  - Katalogda kayıtlı bir ürünün birim fiyatı `canEditPrice` yetkisi olmayan bir kasiyer tarafından değiştirilmeye çalışılırsa işlem `403` ile reddedilir; yetkili fiyat değişiklikleri `SALE_PRICE_OVERRIDE` denetim kaydına yazılır.
  - Çevrimdışı kuyrukta gönderilen iadeler, indirimler ve cari müşteri referansları doğrudan satış uç noktasıyla aynı yetki ve işletme sahipliği kontrollerinden geçirilir.
  - Veresiye/açık hesap satışlarında müşteri kredi limiti aşılırsa satış akışı bozulmadan işletme bildirimi ve denetim kaydı oluşturulur.

## 3. Kimlik Doğrulama, Çok Kiracılı İzolasyon ve Veri Güvenliği
- **Kimlik ve Oturum Yönetimi:** Parolalar/PIN'ler scrypt + rastgele tuz ile saklanır; 5 hatalı denemede 15 dakikalık kilitleme devreye girer. Oturum belirteçleri tekil (`logout`) veya tüm cihazlardan (`logout-all`) iptal edilebilir; opsiyonel RFC 6238 TOTP (2FA) desteklenir.
- **Fiziksel Kiracı Ayrımı:** İzole kayıt akışında her işletmeye ayrı SQLite veritabanı (`ten_<hex>.db`) ve HKDF ile ayrılmış AES-256-GCM şifreleme anahtarı atanır; `.tgbackup` yedekleri yalnızca kendi kiracı anahtarıyla açılabilir.
- **Çapraz İşletme Yazma Koruması:** Ürün kaydetme (`/api/products/upsert`), müşteri kaydetme (`/api/customers`), seri/IMEI kaydı (`/api/products/:id/serials`) ve stok sayım/fire düzeltme (`/api/warehouses/adjust`) uç noktalarında başka işletmeye ait kayıt kimliklerinin üzerine yazılması `403/404` ile engellendi.
- **Yük Hızı ve Kaynak Sınırları:** Giriş/kayıt/MFA, yapay zekâ asistanı ve ödeme uç noktalarına ayrı hız limitleri eklendi; ses sentezi (`data/tts_cache`) disk önbelleği en fazla 200 `.wav` dosyasıyla sınırlandırıldı.

## 4. Akıllı Ürün Yakalayıcı (Smart Scraper) ve Yerel Donanım Köprüsü
- **Yetkilendirme ve Kiracı Kapsamı:** Açık durumdaki operasyonel Smart Scraper uç noktaları (`/api/scraper/overview`, `/sources`, `/jobs`, `/barcodes`, `/categories`, `/prices`, `/images`, `/imports`, `/quarantine`, `/logs`, `/performance`, `/settings`, `/recognize-test`) oturum doğrulaması (`requireAuth`) ve `business_id` filtresi altına alındı; ayarlar hub'ında da yetkisiz kullanıcıların bu sekmeye doğrudan çağrı atması engellendi.
- **Yerel Ağ ve Bulut Meta Veri Koruması:** Donanım keşif ve TCP köprü hedeflerinde POS cihazları için yerel LAN/loopback izinleri korunurken `0.0.0.0`, `::`, IPv4-eşlenmiş IPv6 (`::ffff:169.254.169.254`), `fd00:ec2::254`, `100.100.100.200`, `metadata.google.internal`, `metadata.goog` ve `metadata.azure.com` hedefleri engellendi.
- **Bağımlılık Sağlığı:** `package.json` içindeki üretim ve geliştirme paketleri (`express`, `zod`, `@google/genai`, `three`, `react`, `lucide-react`) gözden geçirildi; güvenli olmayan üçüncü parti ödeme formu veya gömülü gizli anahtar bulunmadı.

---

## PoC Verification

Canlı Express uygulama örneği (`http://127.0.0.1:<ephemeral>`) ve güvenlik birim testleri üzerinde aşağıdaki doğrulamalar çalıştırılıp geçti (`32 / 32` test başarılı):

1. **Yetkisiz Smart Scraper Erişimi Engellendi (`401`):**
   - `GET /api/scraper/overview`, `GET /api/scraper/sources` ve `POST /api/scraper/recognize-test` istekleri oturum belirteci olmadan reddedildi (`HTTP 401`).
   - Geçerli yönetici belirteciyle `GET /api/scraper/overview` yalnızca ilgili işletmenin kayıtlarını döndürerek başarılı oldu (`HTTP 200`).
2. **Satış Fiyatı ve Ödeme Tutarı Manipülasyonu Engellendi (`403` / `400`):**
   - Kasiyer belirteciyle katalog ürününün birim fiyatını `0.01 TL` olarak gönderen `/api/sales/complete` isteği reddedildi (`HTTP 403`).
   - Çevrimdışı senkronizasyon (`/api/sync/push`) üzerinden genel toplamın altında ödeme (`tendered < grandTotal`) gönderen paket reddedildi (`HTTP 400`).
3. **Çapraz İşletme Kayıt Üzerine Yazma ve Ödeme Bağlama Engellendi (`403`):**
   - Farklı işletmeye (`biz-other`) ait ürün kimliğiyle `/api/products/upsert` çağrısı reddedildi (`HTTP 403`).
   - İşletmeye ait olmayan `saleId` ile `/api/payments/tokenize-record` isteği reddedildi (`HTTP 403`).
4. **Genişletilmiş Donanım Hedef Koruması Doğrulandı:**
   - `::`, `::ffff:169.254.169.254`, `fd00:ec2::254`, `100.100.100.200`, `metadata.goog`, `metadata.azure.com` adreslerinin engellendiği; `192.168.1.25` ve `127.0.0.1` POS cihazı adreslerine izin verildiği doğrulandı.
5. **Sektörel Fotoğraf İzolasyonu Doğrulandı:**
   - 22 sektörün tamamında `market` dışındaki sektörlerde ekmek, yumurta, deterjan, bakliyat ve benzeri market görsellerinin başlangıç kataloğunda ve örnek fotoğraf galerisinde yer almadığı otomatik testle doğrulandı.
