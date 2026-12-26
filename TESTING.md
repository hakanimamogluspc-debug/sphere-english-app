# Otomatik testler (api-server)

Entegrasyon testleri: Express uygulaması **gerçek bir Postgres**'e karşı, HTTP üzerinden
(supertest) çağrılır. Mock yok; şema her koşuda sıfırdan kurulur, canlıyla birebir aynı yoldan
(Drizzle şeması + `runStartupMigrations`).

## Kapsam (ilk set)

| Dosya | Ne doğrular |
|---|---|
| `health.test.ts` | `/api/healthz`, 404 JSON, helmet başlıkları, staging `noindex` |
| `auth.test.ts` | KVKK onayı zorunlu, parola kuralı, kayıt (201 + cookie + öğrenci no), e-posta tekilliği, kurum kodu, login 401/200, cookie oturumu, bozuk/yetim token, rol kontrolü |
| `rate-limit.test.ts` | login 10 başarısız → 429 (başarılılar sayılmaz), forgot-password 3 → 429 |
| `internal-payment.test.ts` | www→api HMAC imzası (yok/yanlış/gövde değişmiş → 401), bilinmeyen plan, yeni kullanıcı + abonelik + ödeme kaydı, tekrar ödeme upsert (tek satır), pre-create fatura verisi, cron token |
| `help-center.test.ts` | kategori/makale/arama/öneri/oy, admin CRUD, taslak gizliliği |
| `reminders.test.ts` | hatırlatma dizisi: dokunuş seçimi, idempotentlik, eşik geçişi, tercih, geri dönüş ölçümü, admin istatistik/önizleme |
| `tutor-lessons.test.ts` | Lara ile Ders: kütüphane, başlatma, adım ilerletme (yanlış/doğru/neredeyse), hata defteri, özet, puan, sesli kota, sahiplik, admin CRUD, seed'in admin düzenlemesini ezmemesi (AI çağrıları mock'lu) |
| `tutor-voice.test.ts` | Lara'nın sesi: TR/EN parçalama, duraklama süreleri, ton etiketleri, admin ses ayarları (anahtarsız OpenAI'de kalma, kaydet/oku, önbellek) |
| `storage-backup.test.ts` | Object Storage yardımcıları (konum kodu, güvenli dosya adı, anahtar), yedek şifreleme gidiş-dönüş + yanlış anahtar, Storage Box listesi/saklama süresi, admin durum uçları (yapılandırma yokken) |
| `coupons-admin.test.ts` | Kupon düzenleme (kod, tarih, değer), geçersiz tarih/yüzde reddi, kullanılmamış kuponu silme, kullanılmış kuponu silmeme |
| `ebook-download.test.ts` | E-kitap indirme sayfası (GET hak tüketmez, POST indirir), süresi dolmuş/limit dolu/geçersiz bağlantı sayfaları, admin "linki yenile" |
| `ebook-announce.test.ts` | Bekleme listesine yeni kitap duyurusu: alan filtresi, aynı e-postaya tek mail, kuyruğa alma, pasif kitap engeli, imzalı listeden çıkış |
| `media-library.test.ts` | Medya Kütüphanesi: yükleme, herkese açık link (CORP cross-origin, önbellek, ETag/304, eski adres uyumu), WebP reddi, alt metin, silme, admin yetkisi |
| `live-ebook-catalog.test.ts` | Botların (Instagram, WhatsApp, site asistanı) kullandığı canlı e-kitap kataloğu: güncel fiyat, link, www ile aynı kategori grupları, pasif kitap gizli |
| `site-popups.test.ts` | www pop-up'ları: yayındaki/kapalı ayrımı, doğrulama, bülten kaydında onay şartı, kişiye özel tek kullanımlık kupon, aynı adrese ikinci kupon yok, istatistik, imzalı bültenden çıkış |
| `marketing-suppression.test.ts` | Leads'te listeden çıkarma: işaretleme, toplu gönderimden hariç tutma, sadece çıkmışlara gönderim reddi, imzalı / tek tık çıkış bağlantısı, geri alma |
| `home-banners.test.ts` | Ana sayfa banner'ları: varsayılan 3 slayt, admin ekleme/gizleme, güvensiz bağlantı reddi, yetki, kampanyayı öne çıkaran slayt |
| `campaigns.test.ts` | Kampanya motoru: 3 al 2 öde, sepet eşiği, kademeli adet, süreli kategori indirimi, kampanya–kupon en iyisi, süresi geçmiş kampanya, paket ve kurs kuralları, satır toplamı = ödenecek tutar; admin CRUD + teklif uç noktası |
| `ebook-practice.test.ts` | Kitap pratikleri: PDF'in parçalara bölünmesi, (sahte modelle) çıkarım, ünite devri, tekrar/geçersiz öğe ayıklama, onaylıların yeniden çıkarımda korunması, aynı anda tek iş, ünite toplu onayı, onaysız yayın reddi, admin yetkisi |
| `ebook-practice-student.test.ts` | Öğrenci pratikleri: Leitner aralıkları, mini test üretimi (tekrarsız şıklar, boşluk doldurma), yayın/sahiplik kontrolü, kart tekrarı, test sonucunun kartlara yansıması, AI koç hedef kalıpları ve tur sınırı (sahte modelle) |
| `my-ebooks.test.ts` | Kitaplarım: imzalı bağlantıyla hesap açma (koşul onayı şart, kendiliğinden açılmaz), alımların hesaba bağlanması, kitap listesi, süreli okuma bağlantısı, okuyucuda kaldığı sayfa, başkasının kitabına / bozuk bağlantıya erişim reddi |
| `blog-posts.test.ts` | Blog yazıları: adres (slug) üretimi, yetki, alan doğrulama, taslağın sitede görünmemesi, yayımlama, ileri tarihli yazı, aynı adres engeli, silme |
| `ebook-grants.test.ts` | Admin'in öğrenciye e-kitap tanımlaması: yetki, kitaplıkta görünme ve okuma, satış kaydı açılmaması, tekrar/satın alınmış kitabın atlanması, arama, listeleme, geri alma |
| `marketing-leads.test.ts` | Pazarlama → Leads: tüm kaynaklar (iletişim, bülten, haberdar ol, B2B…) tek listede, aynı e-posta tek satır + kaynaklar, kaynak filtresi, B2B durum/not güncelleme |
| `bot-reply-text.test.ts` | Bot cevabı yarıda kesilirse yarım link ve tamamlanmamış cümle atılır |
| `demo-profile.test.ts` | Demo randevusu öncesi ihtiyaç formu: geçersiz seçenek/puan ayıklama, boş gövde, metin sınırı, en çok zorlandığı durumların sıralaması |
| `homework.test.ts` | Ödevler: yapay zekâdan gelen formun temizlenmesi, öğrenci cevaplarının forma göre ayıklanması, cevaplanmamış soru tespiti, PDF doğrulama, doldurulmuş ödev belgesinin içeriği |
| `lesson-logs.test.ts` | Ders günlüğü: ders kaydı doğrulama (tarih, süre, katılım durumu), boş not, kısmi güncelleme |
| `entitlement.test.ts` | otomatik deneme süresi, süresi geçmiş deneme, aktif abonelik, lazy expiry (past_due / expired), iptal-ama-dönem-sürüyor |

## Yerelde çalıştırma (Docker yoksa — sunucudaki test DB + SSH tüneli)

Kullandığımız yol: test Postgres'i Hetzner sunucusunda, sadece 127.0.0.1'e bağlı; bilgisayardan
SSH tüneliyle erişilir (dışarıya port açılmaz).

```bash
# sunucuda, bir kez oluşturuldu:
docker run -d --name sphere-test-db --restart unless-stopped -p 127.0.0.1:5433:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=sphere_test postgres:16
docker start sphere-test-db      # test koşacağın gün
docker stop  sphere-test-db      # işin bitince (RAM)
```

```powershell
# bilgisayarda — ayrı pencere, açık kalsın:
ssh -N -L 5433:127.0.0.1:5433 root@46.224.223.19
# test penceresi:
$env:TEST_DATABASE_URL = "postgresql://postgres:postgres@localhost:5433/sphere_test"
pnpm run test
```

Bitince tünel penceresini kapat (Ctrl+C) ve sunucuda `docker stop sphere-test-db`.

## Yerelde çalıştırma (Docker varsa)

1. Test veritabanı (bir kez):
   ```powershell
   docker run -d --name sphere-test-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=sphere_test -p 5432:5432 postgres:16
   ```
   Farklı port/kullanıcı için `TEST_DATABASE_URL` ver. **Veritabanı adı "test" içermek zorunda** —
   testler `DROP SCHEMA public` yapar, bu kontrol canlı/staging'e karşı koşmayı engeller.

2. Koş:
   ```powershell
   pnpm run test            # kökten
   pnpm --filter @workspace/api-server run test:watch   # izleme modu
   ```
   İlk koşu şema kurulumu yüzünden ~20–40 sn; sonrakiler daha hızlı.

3. Hepsi birlikte: `pnpm run verify` (typecheck + lint + test).

## CI

`.github/workflows/ci.yml` → `test` job'u: Postgres 16 servisi ayağa kalkar, `pnpm run test` koşar,
JUnit raporu artifact olarak yüklenir. `main` ve `staging` push'larında + PR'larda çalışır.
`check` job'u (typecheck + lint) ayrı koşar; biri kırmızıysa CI kırmızı.

## Ortam

Testler kendi env'ini kurar (`src/test/test-env.ts`): `APP_ENV=staging` + boş allowlist → hiç mail
gitmez, cron'lar kapalı; JWT/HMAC sırları sabit test değerleri; OpenAI/Resend/Iyzico anahtarları
silinir. `.env` dosyana dokunmaz.

## Yeni test yazarken

- `src/test/helpers.ts`: `api()`, `registerUser()`, `tokenFor()`, `createAdmin()`, `internalSignature()`, `resetDb()`.
- Her dosya başında `beforeAll(resetDb)`, sonunda `afterAll(closeDb)`.
- Dosyalar sırayla koşar (tek DB); bir dosya içindeki testler sırayla.
- Dış servise giden kod yolu varsa anahtarsız dala düştüğünden emin ol (test env anahtarları siler).

## Sıradaki adaylar

Kurs kaydı / ders ilerlemesi, e-kitap satın alma akışı (`ebook-purchase`), kupon doğrulama,
şirket yöneticisi raporu yetkisi (`corporate`), webhook (Resend) imza doğrulaması.
