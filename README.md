# 51 Okey

Arkadaşlarla telefondan oynanan, ev kurallı 51 Okey. Cloudflare'in ücretsiz planında çalışır.

- Taşları **sunucu** karıştırır ve dağıtır, hamleleri sunucu doğrular.
- Her telefona **yalnızca kendi eli** gönderilir.
- Oda kodu veya WhatsApp linkiyle katılım, hesap gerekmez.
- Bağlantısı kopan oyuncu linke tekrar tıklayınca kaldığı yerden devam eder. Dönmezse yerine bot oynar.
- Tur süresi (20/30/45/60 sn) dolunca otomatik taş atılır.
- Ana ekrana uygulama gibi eklenebilir (PWA).

## Cloudflare'e kurulum (telefondan, bir kez)

1. **dash.cloudflare.com** adresinden ücretsiz hesap aç.
2. **Workers & Pages** sayfasına git → **Create application** → **GitHub**.
3. İsterse GitHub ile giriş yap ve izin ver, listeden **Okey51** deposunu seç.
4. Proje adı **okey51** olmalı (`wrangler.toml` içindeki adla aynı). Diğer ayarları olduğu gibi bırak → **Save and Deploy**.
5. Bitince oyun `https://okey51.<hesap-adın>.workers.dev` adresinde açılır. Arkadaşlarına bu linki at.

Bu depoya gönderilen her güncelleme otomatik olarak yeniden yayınlanır.

## Telefona uygulama olarak ekleme

- **Android (Chrome):** Linki aç → sağ üstteki ⋮ → **Ana ekrana ekle / Uygulamayı yükle**.
- **iPhone (Safari):** Linki aç → Paylaş düğmesi → **Ana Ekrana Ekle**.

## Dosyalar

- `src/worker.js` — sunucu: oda yönetimi, bağlantılar, sesli sohbet, puan tablosu
- `src/rules.js` — oyun kuralları: karıştırma, açma, işleme, cezalar, puanlama ve botlar
- `tests/` — otomatik sınamalar (`npm install` sonra `npm test`)
- `public/index.html` — oyun ekranı
- `public/manifest.webmanifest`, `public/sw.js`, `public/icon-*.png` — PWA
- `wrangler.toml` — Cloudflare ayarları
