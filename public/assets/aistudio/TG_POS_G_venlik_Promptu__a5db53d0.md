# TG POS – ULTRA GÜVENLİK, MÜŞTER VERİ İZOLASYONU, AYRI VERİTABANI VE GÜVENLİ ÖDEME ALTYAPISI

## MASTER SECURITY PROMPT – KURUMSAL SAAS, ÇOKLU MÜŞTERİ VE FİNANSAL İŞLEM GÜVENLİĞİ

---

# 1. PROJENİN GÜVENLİK HEDEFİ

TG POS, farklı sektörlerde faaliyet gösteren çok sayıda işletmeye ayrı ayrı satılacak ticari bir otomasyon platformudur.

Bu nedenle sistem sıradan, tek işletmeli bir POS uygulaması olarak değil; her müşterinin verilerinin, veritabanının, kullanıcılarının, dosyalarının, ödeme kayıtlarının ve güvenlik sınırlarının birbirinden ayrıldığı profesyonel bir çok müşterili (multi-tenant) ticari platform olarak tasarlanmalıdır.

Sistemin en önemli güvenlik ilkesi:

**BİR MÜŞTERİNİN VERİLERİ, BAŞKA BİR MÜŞTERİ TARAFINDAN HİÇBİR ŞEKİLDE GÖRÜLEMEMELİ, OKUNAMAMALI, DEĞİŞTİRİLEMEMELİ VEYA SİLİNEMEMELİDİR.**

Bu kural yalnızca kullanıcı arayüzü için değil, bütün teknik altyapı için geçerlidir.

Ayrıca TG POS ödeme işlemleri gerçekleştireceği için kredi kartı ve finansal işlem güvenliği en üst düzeyde ele alınmalıdır.

Hedef; PCI DSS, OWASP, güvenli yazılım geliştirme ilkeleri, ilgili ödeme kuruluşu gereklilikleri ve Türkiye'deki KVKK yükimlülükleri dikkate alınarak denetlenebilir bir güvenlik mimarisi oluşturmaktır.

**ÖNEMLİ:** Hiçbir yazılım için yüzde yüz güvenlik veya hiçbir zaman açık oluşmayacağı garantisi verilemez. Bu nedenle hedef yalnızca güvenlik özellikleri eklemek değil; açıkları önleyen, tespit eden, etkilerini sınırlayan, test eden ve olay sonrasında güvenli biçimde kurtarılabilen bir sistem kurmaktır.

---

# 2. ZORUNLU MÜŞTERİ BAZLI AYRI VERİTABANI MİMARİSİ

## 2.1. Her müşteri için ayrı veritabanı

TG POS'u satın alan her işletme için ayrı bir veritabanı oluşturulmalıdır. Bu zorunlu bir mimari gereksinimdir.

Örnek:

- Müşteri A: Elektronik mağazası
- Müşteri B: Market
- Müşteri C: Parfümeri
- Müşteri D: Giyim mağazası
- Müşteri E: Başka bir elektronik mağazası

Her müşteri kendi veritabanına sahip olmalıdır. Örneğin:

- Elektronik mağazası A'nın ürünleri yalnızca kendi veritabanında bulunmalıdır.
- Market B'nin ürünleri yalnızca kendi veritabanında bulunmalıdır.
- Parfümeri C'nin ürünleri yalnızca kendi veritabanında bulunmalıdır.
- Elektronik mağazası E, A ile aynı sektörde olsa bile A'nın verilerine erişememelidir.

**Aynı sektörde faaliyet gösteren iki farklı işletmenin bile veritabanları birbirinden ayrı olmalıdır.** Sektör farklılığı veya aynı sektör olması veri paylaşımı için gerekçe değildir.

## 2.2. Veritabanı izolasyonunun kapsamı

Her müşterinin ayrı veritabanında aşağıdaki veriler bulunmalıdır:

- Ürünler
- Ürün kategorileri
- Barkodlar
- Ürün görselleri ve görsel referansları
- Stok kayıtları
- Depolar
- Satışlar
- Satış detayları
- Ödemeler
- İade ve değişim kayıtları
- Müşteriler
- Tedarikçiler
- Cari hesaplar
- Gelir ve gider kayıtları
- Kullanıcılar
- Kullanıcı yetkileri
- İşletme ayarları
- Sektör yapılandırmaları
- Kampanyalar
- Faturalar ve ilgili belge referansları
- Raporlama verileri
- Scraper geçmişi
- İşlem geçmişi
- Denetim kayıtları
- İşletmeye özel entegrasyon ayarları

Bir müşterinin verileri başka müşterinin veritabanına yazılmamalıdır. Bir müşterinin veritabanındaki veriler başka müşterinin sorgularıyla getirilememelidir.

## 2.3. Ayrı veritabanı, ayrı erişim yetkisi

Her müşteri için:

- Ayrı veritabanı kimliği
- Ayrı veritabanı bağlantı bilgileri
- Ayrı erişim yetkileri
- Ayrı ve kısıtlı uygulama bağlantı hesabı
- Ayrı yedekleme kapsamı
- Ayrı geri yükleme işlemi
- Mümkün olduğunda ayrı şifreleme anahtarı
- Ayrı erişim ve işlem denetimi

bulunmalıdır.

Bir müşterinin uygulama bağlantı hesabı başka müşterinin veritabanına erişememelidir. Veritabanı parolaları ve bağlantı bilgileri kaynak koduna yazılmamalıdır. Müşteri veritabanlarına erişim merkezi ve güvenli bir yönetim katmanı üzerinden kontrol edilmelidir.

## 2.4. Sektör şablonları ile müşteri verilerinin ayrılması

TG POS'un ortak kullanacağı sektör şablonları ile müşterilerin özel işletme verileri birbirinden ayrılmalıdır.

Örnek olarak:

- Ortak sektör tanımları
- Ortak kategori şablonları
- Ortak ürün alanı tanımları
- Ortak sistem modül tanımları

merkezi bir katalogda tutulabilir. Ancak müşterinin kendi ürünleri, stokları, satışları, fiyatları, müşterileri ve işletme bilgileri ortak katalogda tutulmamalıdır.

Örneğin parfümeri sektörünün genel kategori şablonu ortak olabilir; fakat bir parfümeri müşterisinin ürün kayıtları başka bir parfümerinin veritabanına kesinlikle yazılmamalıdır. Ortak şablonların müşteriye uygulanması sırasında müşterinin mevcut verileri silinmemeli veya başka müşteriye aktarılmamalıdır.

## 2.5. Müşteri kayıt ve veritabanı oluşturma süreci

Yeni bir işletme sisteme kaydolduğunda güvenli müşteri oluşturma süreci çalışmalıdır.

1. Yeni müşteri kaydı oluşturulur.
2. Benzersiz ve tahmin edilmesi zor bir müşteri kimliği üretilir.
3. Müşterinin sektör bilgisi kaydedilir.
4. Müşteriye özel veritabanı oluşturulur.
5. Ayrı veritabanı erişim hesabı oluşturulur.
6. Gerekli erişim yetkileri tanımlanır.
7. Gerekliyse müşteriye özel şifreleme anahtarı oluşturulur.
8. Sektör şablonu müşterinin veritabanına uygulanır.
9. Veritabanı bağlantısı ve izolasyonu test edilir.
10. İlk yönetici hesabı güvenli şekilde oluşturulur.
11. Müşterinin kurulumu tamamlanır.
12. Bütün oluşturma adımları denetim kaydına yazılır.

Bu işlemler yarıda kalırsa sistem eksik ve güvensiz müşteri kaydı bırakmamalıdır. Kurulumun başarısız olması hâlinde kısmen oluşturulmuş kaynaklar güvenli biçimde temizlenmeli veya kontrollü bekleme durumuna alınmalıdır.

## 2.6. Müşteri veritabanı adlandırması

Veritabanı isimleri müşteri adı, vergi numarası, telefon numarası veya başka hassas bilgilerden oluşturulmamalıdır. Rastgele ve benzersiz iç kimlikler kullanılmalıdır. Veritabanı adı biliniyor olsa bile bu bilgi erişim yetkisi yerine geçmemelidir.

## 2.7. Veritabanı erişim kontrolü

Müşteri kimliği istemciden gelen bir parametreye veya HTTP başlığına güvenilerek belirlenmemelidir. Örneğin kullanıcı istekte başka bir müşteri kimliği göndererek başka müşterinin veritabanına geçememelidir.

Müşterinin kimliği:

- Doğrulanmış kullanıcı oturumundan
- Sunucu tarafındaki müşteri üyeliğinden
- Yetkili müşteri eşleştirme mekanizmasından

belirlenmelidir.

İstemcinin gönderdiği müşteri kimliği yalnızca seçim bilgisi olarak değerlendirilmeli, yetki kanıtı kabul edilmemelidir. Her veritabanı bağlantısı sunucu tarafında doğrulanmış müşteri bağlamıyla eşleştirilmelidir. Eksik veya doğrulanamayan müşteri bağlamında sistem varsayılan veritabanına bağlanmamalıdır. İşlem reddedilmelidir.

---

# 3. MÜŞTERİLER ARASI VERİ SIZINTISINI ENGELLEME

Ayrı veritabanı oluşturulması tek başına yeterli değildir. Verilerin uygulamanın diğer bütün katmanlarında da birbirinden ayrılması gerekir.

Aşağıdaki sistemlerin tamamı müşteri bazında izole edilmelidir:

- API
- Veritabanı bağlantıları
- Önbellek
- Dosya depolama
- Ürün görselleri
- Oturumlar
- Kullanıcı yetkileri
- Arka plan görevleri
- Scraper görevleri
- Bildirimler
- Raporlama
- Log ve denetim kayıtları
- Yedekler
- Dışa aktarılan dosyalar
- Entegrasyon bağlantıları

## 3.1. API izolasyonu

Her API isteğinde kullanıcının hangi müşteriye ait olduğu doğrulanmalıdır. Bir kullanıcı başka müşterinin ürünlerini, satışlarını, müşterilerini, stoklarını, faturalarını, raporlarını, görsellerini ve ayarlarını görememelidir.

Yetkilendirme her istekte sunucu tarafında yapılmalıdır. Sadece ekrandaki menüleri gizlemek yeterli değildir.

## 3.2. IDOR ve kaynak sahipliği koruması

Bir kullanıcının URL'deki veya API isteğindeki kayıt kimliğini değiştirerek başka müşterinin verisine erişmesi engellenmelidir. Her kayıt için doğru müşteri sahipliği doğrulanmalıdır.

Bir ürünün, satışın, faturanın veya görselin kimliğini tahmin etmek ya da değiştirmek erişim sağlamamalıdır. Yetkisiz erişim denemeleri güvenlik kayıtlarına yazılmalıdır.

## 3.3. Önbellek izolasyonu

Redis veya başka bir önbellek sistemi kullanılıyorsa müşteri verileri birbirine karışmamalıdır. Müşteriye özel her önbellek anahtarı benzersiz müşteri kimliğini içermelidir.

Bir müşterinin ürün arama sonucu başka müşteriye gösterilmemelidir. Oturum, yetki ve kullanıcı tercihleri de müşteri bağlamına göre ayrılmalıdır. Önbellek temizleme işlemleri bir müşterinin verilerini temizlerken diğer müşterilerin verilerine dokunmamalıdır.

## 3.4. Dosya ve görsel izolasyonu

Her müşterinin dosyaları ve ürün görselleri ayrı bir depolama alanında veya güçlü erişim politikalarıyla ayrılmış bir müşteri alanında tutulmalıdır.

- Ayrı müşteri klasörleri veya depolama alanları
- Ayrı dosya erişim izinleri
- Dosya sahipliği kontrolü
- Güvenli dosya yükleme
- Güvenli dosya indirme
- Süreli ve kısıtlı erişim bağlantıları
- Dosya yolu doğrulama
- Yetkisiz dosya erişiminin engellenmesi

Dosya isimlerini değiştirmek veya müşteri kimliğini URL'ye eklemek tek başına güvenlik sağlamaz. Her dosya için sunucu tarafında müşteri sahipliği doğrulanmalıdır.

## 3.5. Arka plan görevlerinin izolasyonu

TG Smart Scraper, TG Smart Image Engine, otomatik raporlama ve diğer arka plan görevleri müşteri bazında çalışmalıdır. Bir müşterinin başlattığı tarama başka müşterinin ürün kataloğuna veri yazmamalıdır.

Görev kuyruğundaki müşteri kimliği güvenilir bir sunucu bağlamından oluşturulmalıdır. Görevi çalıştıran servis, işlem başlamadan önce müşteri yetkisini ve hedef veritabanını yeniden doğrulamalıdır. Yeniden deneme, hata kuyruğu ve görev geçmişi de müşteri bazında ayrılmalıdır.

## 3.6. Müşteri bazında kaynak tüketimi

Bir müşterinin aşırı sayıda scraper görevi, raporlama işlemi veya API isteği başlatması diğer müşterilerin hizmetini kullanılamaz hâle getirmemelidir.

Müşteri bazında:

- API hız sınırı
- İşlem kuyruğu sınırı
- Arka plan görev sınırı
- Eşzamanlı işlem sınırı
- Dosya yükleme sınırı
- Depolama kotası
- Kaynak tüketimi takibi

uygulanmalıdır. Ayrıca sistem genelinde toplam kaynak sınırları da bulunmalıdır.

---

# 4. MÜŞTERİLERİN VERİTABANI YEDEKLEME VE GERİ YÜKLEME GÜVENLİĞİ

Her müşteri için ayrı yedekleme politikası bulunmalıdır.

- Müşteri bazında otomatik yedekleme
- Müşteri bazında manuel yedekleme
- Yedeklerin şifrelenmesi
- Yedeklere erişim yetkilerinin ayrılması
- Yedek bütünlüğü kontrolü
- Geri yükleme testi
- Yedekleme geçmişi
- Başarısız yedekleme bildirimi
- Felaket kurtarma planı

Bir müşterinin yedeği başka müşteriye gösterilmemelidir. Bir müşteri yalnızca kendi verilerini dışa aktarabilmeli ve sözleşme ile mevzuat kapsamında izin verilen işlemleri yapabilmelidir.

Tek bir müşteriyi geri yüklemek için diğer müşterilerin veritabanlarına müdahale edilmemelidir.

Yedekleme sisteminin ana veritabanıyla aynı erişim yetkilerine sahip olması engellenmeli; yedekler ayrı güvenlik sınırlarında korunmalıdır. Yedeklerin yalnızca oluşturulması değil, gerçekten geri yüklenebildiği de düzenli olarak test edilmelidir.

---

# 5. KİMLİK DOĞRULAMA VE KULLANICI GÜVENLİĞİ

## 5.1. Güçlü kimlik doğrulama

- Güvenli parola politikası
- Güvenli parola saklama algoritması
- Çok faktörlü kimlik doğrulama (MFA)
- Yönetici hesapları için zorunlu MFA
- Oturum süresi sınırları
- Şüpheli giriş denetimi
- Başarısız giriş sınırlandırması
- Güvenli parola sıfırlama
- Hesap kurtarma denetimi
- Oturum sonlandırma
- Tüm cihazlardan çıkış
- Kullanıcı oturum geçmişi

Parolalar kesinlikle düz metin olarak saklanmamalıdır. Modern ve güvenli parola hash algoritmaları kullanılmalıdır.

## 5.2. Rol ve yetki sistemi

Kullanıcı rolleri:

- Platform yöneticisi
- İşletme sahibi
- İşletme yöneticisi
- Kasiyer
- Depo sorumlusu
- Muhasebe kullanıcısı
- Şube yöneticisi
- Teknik destek
- Özel yetkili kullanıcı

Her rol yalnızca ihtiyaç duyduğu işlemleri yapabilmelidir. En az yetki prensibi uygulanmalıdır. Bir müşterinin işletme yöneticisi başka müşterinin veritabanına erişememelidir.

## 5.3. Platform yöneticisi ve müşteri yöneticisi ayrımı

TG POS platformunu yöneten kişi ile müşterinin kendi işletmesini yöneten kişi birbirinden ayrılmalıdır. Platform yöneticisi olmak, bütün müşterilerin verilerini günlük işlemler sırasında sınırsız görüntüleme yetkisi anlamına gelmemelidir.

Teknik destek erişimi:

- Açık yetkiye bağlı olmalı.
- Belirli bir müşteriyle sınırlandırılmalı.
- Gerektiğinde süreli olmalı.
- Neden erişildiği kaydedilmeli.
- Yapılan işlemler denetlenebilmeli.
- İşlem tamamlanınca yetki kaldırılmalıdır.

Acil durum erişimi ayrı bir onay ve denetim süreciyle yürütülmelidir.

---

# 6. KREDİ KARTI VE ÖDEME GÜVENLİĞİ – EN KRİTİK BÖLÜM

TG POS ödeme işlemleri gerçekleştireceği için kredi kartı bilgilerinin korunması en yüksek öncelikli güvenlik gereksinimidir. Bu bölümde hiçbir kolaylık veya geliştirme tercihi ödeme güvenliğinin önüne geçmemelidir.

## 6.1. TG POS kredi kartı bilgilerini saklamamalıdır

TG POS'un kendi veritabanında aşağıdaki hassas kart bilgileri tutulmamalıdır:

- Tam kredi kartı numarası (PAN)
- CVV / CVC / CID
- Kart PIN'i
- Kartın manyetik şerit veya tam iz verileri
- PIN blok verileri
- Kart doğrulama sırları
- Ödeme kuruluşunun gizli kimlik doğrulama bilgileri

Özellikle CVV/CVC gibi hassas doğrulama verileri işlem onaylandıktan sonra hiçbir şekilde saklanmamalıdır. Şifrelenmiş biçimde saklamak da bu yasağı ortadan kaldırmaz.

Bu veriler veritabanına, log kayıtlarına, hata raporlarına, analitik sistemlere, yedeklere, dosyalara, tarayıcı depolamasına ve uygulama günlüklerine yazılmamalıdır.

## 6.2. Yetkili ödeme kuruluşu kullanımı

Kart ödemeleri, gerekli yetkilere sahip banka veya ödeme kuruluşunun güvenli ödeme altyapısı üzerinden gerçekleştirilmelidir.

Ödeme entegrasyonu seçilirken:

- Yetkili ödeme kuruluşu olması
- PCI DSS kapsamındaki güvenlik durumunun doğrulanması
- Güvenli API sağlaması
- Tokenizasyon desteği
- Güvenli ödeme sayfası veya hosted fields desteği
- İşlem doğrulama desteği
- İade ve iptal desteği
- Webhook güvenliği
- İşlem geçmişi
- Hata yönetimi
- Türkiye'deki mevzuata uygunluğu

incelenmelidir. Ödeme kuruluşunun PCI DSS uygunluğu veya sertifikasyonu doğrulanmadan varmış gibi kabul edilmemelidir.

## 6.3. Hosted Payment Page ve Tokenization

Öncelikli yöntem, kart bilgilerinin doğrudan ödeme kuruluşunun kontrolündeki güvenli ödeme alanına girilmesidir. Mümkün olduğunda hosted payment page veya ödeme kuruluşunun güvenli hosted fields çözümü kullanılmalıdır.

Kart bilgileri TG POS sunucusuna gönderilmemelidir. Ödeme kuruluşu kart işlemini gerçekleştirir ve TG POS'a işlem sonucu ile güvenli referans veya token döndürür.

TG POS yalnızca gerekli ve izin verilen bilgileri saklamalıdır:

- Ödeme kuruluşu adı
- İşlem referansı
- İşlem kimliği
- Token (sağlayıcının kullanım şartlarına göre)
- İşlem tutarı
- Para birimi
- İşlem tarihi
- İşlem durumu
- İade durumu
- Maskelenmiş kart bilgisi (yalnızca sağlayıcının izin verdiği biçimde)
- Ödeme yöntemi

Token, gerçek kart numarası gibi değerlendirilerek korunmalıdır. Tokenın kapsamı, kullanılabilirliği ve iptal yöntemi ödeme sağlayıcısının dokümantasyonuna göre uygulanmalıdır.

## 6.4. Kart bilgisi giriş alanları

Kart numarası, CVV ve son kullanma tarihi TG POS'un kendi form alanlarından toplanmamalıdır. Ödeme kuruluşunun güvenli ödeme bileşeni kullanılmalıdır.

Kart bilgilerinin TG POS backend'ine, veritabanına veya log sistemine ulaşmadığı teknik olarak doğrulanmalıdır. Kullanıcı deneyimi için ödeme sayfası TG POS tasarımına benzetilse bile kart verilerinin işlenmesi ödeme kuruluşunun güvenli alanında kalmalıdır.

## 6.5. Fiziksel POS ve kart okuyucu entegrasyonu

TG POS fiziksel mağazada kartla ödeme alacaksa PCI gerekliliklerine uygun, yetkili banka veya ödeme kuruluşunun sağladığı terminal entegrasyonu kullanılmalıdır.

TG POS uygulaması kartın PIN bilgisini veya ham kart verisini kendisi okumamalıdır. Kart terminalinden uygulamaya yalnızca gerekli işlem sonucu ve güvenli işlem referansları aktarılmalıdır. Kullanılan terminalin ve entegrasyonun uygunluğu ödeme kuruluşuyla doğrulanmalıdır.

## 6.6. Ödeme işlemi doğrulaması

Ödeme başarılı bilgisi yalnızca kullanıcının tarayıcısından veya istemci uygulamasından gelen yanıta güvenilerek kabul edilmemelidir. Ödeme sonucu sunucu tarafında doğrulanmalıdır.

- Ödeme kuruluşundan gelen işlem doğrulanmalı.
- İşlem kimliği kontrol edilmeli.
- Tutar kontrol edilmeli.
- Para birimi kontrol edilmeli.
- İşlem durumu doğrulanmalı.
- Müşteri ve satış ilişkisi kontrol edilmeli.
- Aynı işlemin tekrar işlenmesi engellenmeli.

Ödeme sağlayıcısından doğrulanmış başarı cevabı gelmeden satış tahsil edilmiş sayılmamalıdır.

## 6.7. Webhook güvenliği

Ödeme kuruluşundan gelen webhook bildirimleri güvenli biçimde doğrulanmalıdır.

- İmza doğrulaması
- Sağlayıcı dokümantasyonuna uygun kimlik doğrulama
- Tekrar oynatma saldırılarına karşı koruma
- Zaman damgası kontrolü
- İşlem kimliği kontrolü
- Idempotency
- Yinelenen bildirim kontrolü
- Hatalı bildirim reddi
- Webhook işlem kayıtları

Webhook isteğinin yalnızca doğru URL'ye gelmesi güvenilir olduğunu kanıtlamaz. İmza ve kaynak doğrulaması başarısızsa işlem uygulanmamalıdır.

## 6.8. Çift ödeme ve tutarsız satış önleme

Ödeme işlemleri sırasında şunlar engellenmelidir:

- Aynı satışın iki kez tahsil edilmesi
- Aynı ödemenin iki kez kaydedilmesi
- Ödeme başarılı olduğu hâlde satışın başarısız görünmesi
- Satış tamamlandığı hâlde ödemenin alınmaması
- İade işleminin iki kez yapılması
- Aynı webhook'un tekrar işlenmesi

Idempotency anahtarları kullanılmalıdır. Satış ve ödeme kayıtları arasında tutarlı işlem yönetimi bulunmalıdır. Belirsiz ödeme durumunda sistem yeniden tahsilat başlatmak yerine önce ödeme kuruluşundan mevcut işlem durumunu doğrulamalıdır.

## 6.9. İade ve iptal güvenliği

- İade yalnızca yetkili kullanıcı tarafından yapılmalıdır.
- İade tutarı orijinal işlemle doğrulanmalıdır.
- İade geçmişi tutulmalıdır.
- İade işlemi tekrar edilmemelidir.
- İptal ve iade işlemleri denetlenmelidir.
- Gerekli durumlarda yönetici onayı istenmelidir.
- Ödeme kuruluşunun işlem durumu doğrulanmalıdır.

## 6.10. Ödeme sırları ve API anahtarları

Ödeme kuruluşunun:

- API Secret Key
- Private Key
- Webhook Secret
- Access Token
- Client Secret
- Sertifika ve özel anahtarları

kaynak koduna yazılmamalıdır. Bu bilgiler güvenli secrets manager veya uygun anahtar yönetim sisteminde saklanmalıdır.

Frontend koduna gizli anahtar gönderilmemelidir. Gizli anahtarlar loglara yazılmamalıdır. Anahtar yenileme ve iptal prosedürü bulunmalıdır.

---

# 7. ŞİFRELEME VE ANAHTAR YÖNETİMİ

## 7.1. Aktarım sırasında şifreleme

Uygulama ile sunucu arasındaki bağlantılarda güncel ve güvenli TLS kullanılmalıdır. HTTP üzerinden hassas veri aktarımına izin verilmemelidir. Güvenli olmayan bağlantılar HTTPS'e yönlendirilmelidir. TLS sertifika yönetimi ve yenileme süreci kontrol edilmelidir.

## 7.2. Saklanan verilerin şifrelenmesi

Aşağıdaki veriler uygun risk sınıflandırmasına göre şifrelenmelidir:

- Müşteri verileri
- Kullanıcıya ait hassas bilgiler
- İşletme bilgileri
- Veritabanı yedekleri
- Hassas entegrasyon ayarları
- Özel anahtarlar
- Gizli erişim bilgileri

Veritabanı ve depolama şifrelemesi kullanılmalıdır. Gerekli durumlarda uygulama seviyesinde alan bazlı şifreleme de uygulanmalıdır.

## 7.3. Müşteri bazlı şifreleme anahtarları

Mümkün ve mimari açıdan uygun olduğunda her müşteri için ayrı veri şifreleme anahtarı kullanılmalıdır. Bir müşterinin anahtarı başka müşterinin verilerini çözmek için kullanılmamalıdır.

Anahtarlar uygulama kaynak kodunda tutulmamalıdır. Anahtar yönetimi KMS veya güvenli secrets management altyapısıyla yapılmalıdır. Anahtar erişimleri denetlenmeli ve gerektiğinde anahtar rotasyonu uygulanmalıdır. Anahtar silme veya yenileme işlemleri veri kurtarma ve yedekleme sonuçları değerlendirilerek yapılmalıdır.

---

# 8. SUNUCU, API VE AĞ GÜVENLİĞİ

Aşağıdaki önlemler mimariye uygun biçimde değerlendirilmeli ve uygulanmalıdır:

- Güvenli sunucu yapılandırması ve gereksiz servislerin kapatılması
- Ağ segmentasyonu
- Veritabanlarının internete doğrudan açılmaması
- Güvenlik duvarı
- WAF
- DDoS koruması
- API rate limiting
- IP ve oturum bazlı saldırı tespiti ve engelleme
- Güvenli HTTP başlıkları (HSTS, Content-Security-Policy, X-Content-Type-Options, X-Frame-Options)
- CORS kurallarının yalnızca izinli alan adlarıyla sınırlandırılması
- CSRF koruması
- Bağımlılıkların ve sunucu yazılımlarının düzenli güncellenmesi
- Yönetim panellerine yalnızca yetkili IP veya VPN üzerinden erişim

## 8.1. Girdi doğrulama ve yaygın saldırılara karşı koruma

İstemciden gelen hiçbir veriye güvenilmemelidir. Bütün girdiler sunucu tarafında doğrulanmalıdır.

- SQL injection'a karşı parametreli sorgular kullanılmalı; sorgular string birleştirmeyle oluşturulmamalıdır.
- XSS'e karşı çıktılar kodlanmalı, kullanıcıdan gelen HTML temizlenmelidir.
- Komut enjeksiyonuna karşı kullanıcı girdisi hiçbir zaman sistem komutuna dönüştürülmemelidir.
- SSRF'ye karşı scraper ve dış bağlantı yapan her özellik izinli adres listesiyle sınırlandırılmalı, iç ağ adreslerine erişim engellenmelidir.
- Dosya yüklemelerinde dosya türü, boyut ve içerik doğrulanmalı; yüklenen dosya çalıştırılamaz alanda saklanmalıdır.
- Mass assignment'a karşı istemciden gelen alanlar açık bir izinli listeyle eşleştirilmelidir; kullanıcı kendi rolünü veya müşteri kimliğini istekle değiştirememelidir.
- Hata mesajlarında teknik ayrıntı, sorgu veya dosya yolu kullanıcıya gösterilmemelidir.

## 8.2. İç servisler ve yönetim erişimi

İç servisler birbirine yalnızca gereken yetkiyle bağlanmalıdır. Yönetim erişimi ayrı bir ağ sınırında tutulmalı, sunucuya doğrudan erişim anahtar tabanlı kimlik doğrulama ve çok faktörlü doğrulamayla yapılmalıdır. Paylaşılan yönetici hesapları kullanılmamalıdır.

---

# 9. UYGULAMA VE İSTEMCİ GÜVENLİĞİ (WEB VE MASAÜSTÜ/EXE)

TG POS web tabanlı geliştirilip masaüstünde EXE olarak çalıştırılabileceği için istemci tarafı da güvenli tasarlanmalıdır.

- Gizli anahtarlar, parolalar ve ödeme sırları istemci koduna veya EXE paketine gömülmemelidir.
- Tarayıcı veya yerel depolamada hassas veri tutulmamalıdır; oturum bilgileri güvenli ve HttpOnly çerezlerle yönetilmelidir.
- Yerel veritabanı kullanılıyorsa şifrelenmeli, dosya erişim izinleri kısıtlanmalıdır.
- Uygulama güncellemeleri imzalı olmalı; imzası doğrulanmayan güncelleme kurulmamalıdır.
- EXE paketi kod imzalama sertifikasıyla imzalanmalıdır.
- Elektron veya benzeri sarmalayıcı kullanılıyorsa node entegrasyonu kapalı, bağlam izolasyonu açık olmalı ve uzak içerik çalıştırılmamalıdır.
- Güvenlik ayarları ve yetki kontrolleri yalnızca istemcide değil, sunucuda da uygulanmalıdır.

## 9.1. Lisans ve kopyalama koruması

Satılan uygulamanın izinsiz çoğaltılması engellenmelidir.

- Müşteriye özel lisans anahtarı
- Lisansın sunucu tarafında doğrulanması
- Lisansın cihaza veya kuruluma bağlanabilmesi
- Süreli veya iptal edilebilir lisans
- Lisans ihlali denemelerinin kaydı

Lisans kontrolü müşterinin satış yapmasını gereksiz yere engellememeli; çevrimdışı kalma durumunda kontrollü bir tolerans süresi tanınmalıdır.

---

# 10. LOGLAMA, DENETİM VE İZLEME

- Giriş, çıkış, başarısız giriş, yetki değişikliği, iade, iptal, fiyat değişikliği, silme ve dışa aktarma gibi kritik işlemler denetim kaydına yazılmalıdır.
- Her kayıtta işlemi yapan kullanıcı, müşteri kimliği, zaman, işlem türü ve sonuç bulunmalıdır.
- Denetim kayıtları değiştirilemez veya silinemez şekilde korunmalıdır.
- Loglara parola, token, kart verisi, gizli anahtar veya kişisel verinin tamamı yazılmamalıdır.
- Loglar müşteri bazında ayrılmalı, bir müşterinin logu başka müşteriye görünmemelidir.
- Şüpheli davranışlar (çok sayıda başarılı olmayan giriş, olağan dışı iade, toplu veri indirme) için uyarı üretilmelidir.
- Log saklama süresi mevzuata ve sözleşmeye göre belirlenmelidir.

---

# 11. KVKK VE KİŞİSEL VERİ KORUMA

- Yalnızca gerekli kişisel veri toplanmalıdır (veri minimizasyonu).
- Müşteri (işletme) veri sorumlusu, TG POS ise veri işleyen rolünde ele alınmalı; bu ilişki sözleşmeyle belirlenmelidir.
- Kişisel veriler için saklama ve imha süreleri tanımlanmalıdır.
- İlgili kişinin bilgi talebi, düzeltme ve silme talepleri karşılanabilmelidir.
- Veri ihlali durumunda ilgili kuruma ve etkilenen kişilere mevzuattaki süre içinde bildirim yapılabilmesi için süreç hazır olmalıdır.
- Kişisel veriler yurt dışına aktarılacaksa mevzuata uygunluk ayrıca değerlendirilmelidir.
- Müşteri sözleşmeleri ve aydınlatma metinleri hukuki danışmanla hazırlanmalıdır.

---

# 12. OLAY MÜDAHALE VE KURTARMA PLANI

Güvenlik olayı olması hâlinde izlenecek süreç önceden tanımlanmalıdır.

1. Olayın tespiti ve kayda alınması
2. Etkilenen müşteri ve sistemlerin izole edilmesi
3. Erişim anahtarlarının, parolaların ve oturumların iptal edilmesi
4. Kök nedenin bulunması ve açığın kapatılması
5. Temiz yedekten geri yükleme
6. Etkilenen müşterilere ve gerekiyorsa ilgili kuruma bildirim
7. Olay sonrası inceleme ve önlemlerin güncellenmesi

Bir müşteriyle ilgili olay, diğer müşterilerin hizmetini etkilemeden yönetilebilmelidir. Müşteri bazında hesap dondurma ve acil kapatma özelliği bulunmalıdır.

---

# 13. TEST, DENETİM VE GÜVENLİ GELİŞTİRME

- Her sürümden önce güvenlik testi yapılmalıdır.
- Müşteriler arası veri sızıntısı (başka müşteri kimliğiyle istek gönderme, kayıt kimliği değiştirme) için özel testler yazılmalıdır.
- Ödeme akışı için çift tahsilat, tekrar eden webhook, hatalı imza ve tutar uyuşmazlığı testleri yapılmalıdır.
- Bağımlılıklar bilinen açıklara karşı düzenli taranmalıdır.
- Kod incelemesi yapılmalı, gizli anahtar sızıntısı için kod taraması uygulanmalıdır.
- Yayına çıkmadan önce bağımsız sızma testi yaptırılması değerlendirilmelidir.
- Test ortamında gerçek müşteri veya kart verisi kullanılmamalıdır.
- Test ortamı ile canlı ortam birbirinden ayrılmalıdır.

---

# 14. YAPAY ZEKÂ MODELİ İÇİN ÇALIŞMA KURALLARI

Bu güvenlik çalışması yapılırken aşağıdaki kurallara kesin olarak uyulmalıdır.

- Yalnızca istenen güvenlik değişikliği yapılmalı, istenmeyen hiçbir bölüme, tasarıma veya özelliğe dokunulmamalıdır.
- Mevcut çalışan özellikler bozulmamalıdır.
- Güvenlik değişiklikleri küçük ve ayrı adımlarla uygulanmalı; her adımdan sonra neyin değiştiği açıkça belirtilmelidir.
- Eksik, belirsiz veya mimariye bağlı bir nokta varsa tahmin yürütülmemeli, önce soru sorulmalıdır.
- Güvenlik gerektiren hiçbir yerde kolay ama güvensiz çözüm tercih edilmemelidir.
- Gizli anahtar, parola veya kart verisi hiçbir koşulda koda yazılmamalıdır.
- Yapılan her güvenlik değişikliği sonunda nasıl test edileceği açıklanmalıdır.
- Hiçbir yazılım için yüzde yüz güvenlik garantisi verilmemeli; kalan riskler dürüstçe belirtilmelidir.

---

# 15. UYGULAMA SIRASI (ÖNERİLEN ÖNCELİK)

1. Kart verisinin hiçbir yerde saklanmadığının ve güvenli ödeme altyapısının doğrulanması
2. Kimlik doğrulama, roller ve yetkilendirme
3. Müşteri veri izolasyonu ve ayrı veritabanı yapısı
4. Gizli anahtarların koddan çıkarılması ve şifreleme
5. Yedekleme ve geri yükleme
6. Girdi doğrulama ve API koruması
7. Loglama ve denetim
8. Lisans koruması ve imzalı güncelleme
9. KVKK süreçleri, olay müdahale planı ve test

Her adım ayrı bir görev olarak, bir öncekinin sonucu doğrulandıktan sonra uygulanmalıdır.
