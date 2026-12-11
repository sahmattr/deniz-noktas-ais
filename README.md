# Deniz Noktası — AIS anlık görüntüsü

Türkiye denizleri için her 20 dakikada bir alınan AIS anlık görüntüsü.
`ais-veri` dalındaki `ais.json` tek dosyadır ve her turda baştan yazılır.

    https://raw.githubusercontent.com/sahmattr/deniz-noktas-ais/ais-veri/ais.json

Veri kaynağı [aisstream.io](https://aisstream.io). Burada yalnız halka açık AIS
yayını ve onu toplayan betik var; uygulamanın kendisi ayrı bir depoda.
Kişisel kullanım için; resmî seyir kaynağı değildir.

## Kurulum

1. aisstream.io → Create API key
2. Settings → Secrets and variables → Actions → `AIS_ANAHTAR`
3. Actions → "AIS anlık görüntü" → Run workflow

## İkinci kaynak (isteğe bağlı)

aisstream topluluk beslemeli: gönüllü alıcının olduğu yerde kalın, olmadığı
yerde ince. 18 Kasım 2026 ölçümünde 504 geminin 300'ü Egeydi, Marmara'da 8
gemi vardı. Bağımsız bir beslemenin aynı boşluklara düşmesi gerekmez, bu
yüzden ikinci kaynak eklenebilir:

1. pelyr.com → ücretsiz hesap → API anahtarı (Free planı ticari olmayan
   kullanım için; açık kaynak ve araştırma için başvuruyla Community planı var)
2. Settings → Secrets and variables → Actions → `PELYR_ANAHTAR`

Secret tanımlı değilse Pelyr sessizce atlanır, tur aisstream ile tamamlanır.
Tersi de doğru: aisstream bağlantısı kurulamazsa (ölçüldü, ara sıra anlık
reddediyor) üç kez denenir, yine olmazsa tur Pelyr ve önceki görüntüyle
tamamlanır. Tur ancak hiçbir canlı kaynaktan gemi gelmediğinde düşer.
İki liste MMSI'ye göre harmanlanır: aynı gemide yeni mevki kazanır, bir
kaynakta olmayan alan (ad, tip, varış, boy) diğerinden korunur.

Pelyr beş deniz kutusuyla sorgulanır (Marmara ve Boğazlar, Karadeniz, Ege,
Doğu Akdeniz, Güneybatı Akdeniz). Sebep ölçülmüş: tek kutu Free planın
1000 gemi sınırına dayanıyordu ve kutunun büyük kısmı karaydı. Limanlar ve
boğazlar kutuların içinde, Anadolu içi değil. Bir kutu `truncated` dönerse
log onu KIRPIK diye yazar: o kutuyu bölmek daha çok temas verir.

Free planın istek bütçesi kısa pencereli bir hız sınırı: 429 yanıtı
`retry-after` veriyor (ölçülen 53 saniye). Toplayıcı o kadar bekleyip aynı
kutuyu yeniden deniyor; bekleme toplamı 200 saniyeyi aşarsa vazgeçiyor.
Yedek olarak kutular turlar arasında da döner: Marmara her turda ilk,
kalanlar sırayla. Anlık görüntü 6 saat biriktiği için liste yine tam kalır.
Bütçe dolunca o tura kadar alınan kutular korunur, atılmaz.

## Denizaltı ve sonar haberleri

Aynı depo ikinci bir iş daha koşuyor: `haber_topla.mjs` günde bir kez açık
RSS/Atom beslemelerini okuyor, denizaltı ve sualtı akustiğiyle ilgili olanları
süzüyor ve `haber-veri` dalına `haber.json` yazıyor.

    https://raw.githubusercontent.com/sahmattr/deniz-noktas-ais/haber-veri/haber.json

Beslemeler için anahtar gerekmiyor; hepsi herkese açık. Kurulum tek adım:
Actions → "Denizaltı ve sonar haberleri" → Run workflow.

Dosya 60 gün ve en çok 200 kayıt taşıyor; her kayıtta başlık, kısa özet,
kaynak adı, kaynağın dili ve özgün bağlantı var.

### Çeviri

`haber_ceviri.mjs` yabancı başlık ve özeti Türkçeye çeviriyor; çevrilen kayıt
`c: 1` ile damgalanıyor, uygulama rozeti ona bakıyor. Düz makine çevirisi
askeri terimlerde güvenilmez, o yüzden çeviri 40 terimlik bir sözlükle
birlikte bir dil modeline veriliyor ve dönen her kayıt tek tek denetleniyor:
boş, İngilizcenin aynısı ya da uzunluğu saçmalamış çeviri yazılmıyor — kayıt
İngilizce ve damgasız kalır, ertesi gün yeniden denenir.

Bunun için tek gizli gerekiyor: Settings → Secrets and variables → Actions →
`ANTHROPIC_API_KEY`. Gizli yoksa iş düşmez, haberler İngilizce kalır.

Haber metinleri kaynakların kendisine ait; burada yalnız başlık, kısa alıntı
(çevirisi) ve bağlantı var.

Bu klasör ana projedeki `ais_depo.py` ile üretilir, elle değiştirme.
