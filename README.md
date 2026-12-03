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
2. Sol menüden **Compute (Workers)** → **Workers & Pages** → **Create** → **Import a repository** seç.
3. GitHub'ı bağla ve **Okey51** deposunu seç.
4. Ayarları olduğu gibi bırak (deploy komutu: `npx wrangler deploy`) ve **Deploy** de.
5. Bitince sana `https://okey51.<hesap-adın>.workers.dev` gibi bir adres verir. Oyunun linki bu.

Bu depoya gönderilen her güncelleme otomatik olarak yeniden yayınlanır.

## Telefona uygulama olarak ekleme

- **Android (Chrome):** Linki aç → sağ üstteki ⋮ → **Ana ekrana ekle / Uygulamayı yükle**.
- **iPhone (Safari):** Linki aç → Paylaş düğmesi → **Ana Ekrana Ekle**.

## Dosyalar

- `src/worker.js` — sunucu: oda yönetimi, karıştırma, kural doğrulama, süre ve botlar
- `public/index.html` — oyun ekranı
- `public/manifest.webmanifest`, `public/sw.js`, `public/icon-*.png` — PWA
- `wrangler.toml` — Cloudflare ayarları
