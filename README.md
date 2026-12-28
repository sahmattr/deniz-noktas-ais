# Deniz Noktası — AIS anlık görüntüsü

Türkiye denizleri için her 20 dakikada bir alınan AIS anlık görüntüsü.
`ais-veri` dalındaki `ais.json` tek dosyadır ve her turda baştan yazılır.

    https://raw.githubusercontent.com/sahmattr/deniz-noktas-ais/ais-veri/ais.json

Veri kaynağı [aisstream.io](https://aisstream.io). Burada yalnız halka açık AIS
yayını ve onu toplayan betik var; uygulamanın kendisi ayrı bir depoda.
Kişisel kullanım için; resmî seyir kaynağı değildir.

**aisstream.io 31 Aralık 2026'da kapanıyor** (kendi sayfasındaki duyuru; yeni
anahtar da vermiyor). 23 Aralık'tan beri aboneliği onaylıyor ama gemi
göndermiyor. O günden sonra tek canlı kaynak Pelyr: `PELYR_ANAHTAR` artık
isteğe bağlı değil, gerekli. `AIS_ANAHTAR` silinebilir, toplayıcı onsuz çalışır.

## Kurulum

1. aisstream.io → Create API key (artık verilmiyor, yukarıdaki nota bak)
2. Settings → Secrets and variables → Actions → `AIS_ANAHTAR`
3. Actions → "AIS anlık görüntü" → Run workflow

## Kapalı dosya (geçiş sürüyor)

Uygulama gemi dosyasını artık kendi adresinden, girişin arkasından okuyabiliyor.
`ais_kv.mjs` her turda dosyayı Cloudflare KV'ye de yazar. Gerekenler:

- Gizliler: `CF_HESAP` (Cloudflare hesap kimliği), `CF_ANAHTAR` (yalnız Workers KV
  Storage yetkili API jetonu)
- `ais.yml` içinde `KV_KIMLIK` (KV alanının kimliği; gizli değil)

Biri eksikse bu yarı atlanır. Herkes yeni sürüme geçince `ais.yml` içinde
`ACIK_DOSYA: "hayir"` yapılır, ardından `ais-veri` dalı silinir.
Sınaması: `node ais_kv_sina.mjs`.

## İkinci kaynak: Pelyr

Kaynak sözü, uygulamada gösterildiği haliyle: AIS data from Pelyr (pelyr.com),
Pelyr Data Licence 2.0.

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
tamamlanır. Bağlantı kurulup 90 saniyede hiç gemi mesajı gelmezse kalan süre
beklenmez, Pelyr'e geçilir. Pelyr 5xx ya da ağ hatası verirse 15, 30, 60 ve 90
saniye arayla yeniden denenir (28 Aralık 2026'da sekiz kutu iki saniye içinde
502 döndü ve tur düştü). Tur ancak hiçbir canlı kaynaktan gemi gelmediğinde düşer.
İki liste MMSI'ye göre harmanlanır: aynı gemide yeni mevki kazanır, bir
kaynakta olmayan alan (ad, tip, varış, boy) diğerinden korunur.

Pelyr beş deniz kutusuyla sorgulanır (Marmara ve Boğazlar, Karadeniz, Ege,
Doğu Akdeniz, Güneybatı Akdeniz). Sebep ölçülmüş: tek kutu Free planın
1000 gemi sınırına dayanıyordu ve kutunun büyük kısmı karaydı. Limanlar ve
boğazlar kutuların içinde, Anadolu içi değil. Bir kutu `truncated` dönerse
log onu KIRPIK diye yazar: o kutuyu bölmek daha çok temas verir.

Free planın istek bütçesi kısa pencereli bir hız sınırı: 429 yanıtı
`retry-after` veriyor (ölçülen 53 saniye). Toplayıcı o kadar bekleyip aynı
kutuyu yeniden deniyor; bekleme toplamı 240 saniyeyi aşarsa vazgeçiyor.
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
kaynak adı, kaynağın dili, özgün bağlantı ve (varsa) Türkçe okuma özeti var.

### Okuma özeti

`haber_metin.mjs` haberin sayfasını indirip makale gövdesini çıkarıyor,
`haber_ozet.mjs` o gövdeden Türkçe bir okuma özeti yazdırıyor (`m` alanı).
Uygulama habere dokununca bu özeti ÇEVRİMDIŞI gösteriyor; eskiden tek
yapılabilen şey kaynağın sitesini açmaktı, o da internet istiyordu.

**Makalenin gövdesi bu dosyada TUTULMUYOR.** Sayfadan çekilen metin yalnız
özet üretmek için modele veriliyor ve atılıyor; `haber.json`'da duran şey
kaynağın yazısı değil, modelin kendi cümleleriyle yazdığı Türkçe özet ve
kaynağa bağlantı. Bu depo herkese açık olduğu için bilerek böyle.

Kota: bir model isteğinde 4 makale, bir koşumda en çok 3 istek — yani günde
en çok 12 habere özet yazılıyor, en yeniden eskiye. Birikim bir günde değil
birkaç günde doluyor. Sayfası alınamayan ya da özeti denetimi geçemeyen
haber `mx` sayacı alıyor; 3 denemeden sonra bırakılıyor (çerez duvarı ya da
JS ile çizilen sayfalar her gün yeniden denenip kota yemesin diye).

Bazı kaynaklar otomatik okuyucuyu reddediyor (ölçüldü: news.usni.org HTTP
403). O haberler özetsiz kalır, bağlantıyla okunur — engeli aşmaya
çalışmıyoruz.

### Çeviri

`haber_ceviri.mjs` yabancı başlık ve özeti Türkçeye çeviriyor; çevrilen kayıt
`c: 1` ile damgalanıyor, uygulama rozeti ona bakıyor. Düz makine çevirisi
askeri terimlerde güvenilmez, o yüzden çeviri 40 terimlik bir sözlükle
birlikte bir dil modeline veriliyor ve dönen her kayıt tek tek denetleniyor:
boş, İngilizcenin aynısı ya da uzunluğu saçmalamış çeviri yazılmıyor — kayıt
İngilizce ve damgasız kalır, ertesi gün yeniden denenir.

Çeviri iki sağlayıcıdan biriyle koşuyor; gizli Settings → Secrets and
variables → Actions altına konuyor:

  - `GEMINI_API_KEY` — Google Gemini, ücretsiz katman (günde 20 istek).
    Çeviri günde TEK istek olduğu için kota rahat yetiyor. Ortamda bu
    anahtar varsa varsayılan budur.
  - `ANTHROPIC_API_KEY` — Claude. Terim doğruluğu daha yüksek, ücretli.

İkisi de varsa ücretsiz olan seçilir. Hiçbiri yoksa iş düşmez, haberler
İngilizce kalır.

## 60 gün kuralı — ikisini birden durdurabilir

GitHub, AÇIK bir depoda 60 gün depo etkinliği olmazsa zamanlanmış iş
akışlarını kendiliğinden KAPATIYOR. Bu depodaki iki iş de zamanlanmış,
yani kapanma hem AIS mevkilerini hem haberleri birden durdurur. Haber
verilir ama yalnız iş akışını en son değiştirene, e-postayla; kaçması kolay.

Veri commit'leri bunu önlemiyor: ikisi de `GITHUB_TOKEN` ile, bot adına
gönderiyor (`ais-bot`, `haber-bot`). Token'la atılan commit'in etkinlik
sayılıp sayılmadığını GitHub belgelemiyor, bunu kapanma gününden önce
ölçmenin de yolu yok.

`canli_tut.yml` o bilinmeyene dayanmıyor: ayda iki kez, main'in son
commit'i 20 günden eskiyse, DEPO SAHİBİNİN kimliğiyle boş bir commit
atıyor. Gereken gizli: `CANLI_JETON` — fine-grained personal access token,
yalnız bu depo, tek yetki Contents: Read and write. Jeton yoksa iş düşmez,
günlüğe uyarı basar ve koruma kapalı kalır. Jetonun süresi dolarsa koruma
sessizce biter, son kullanma tarihini uzun tut.

Kapandığını görürsen: Actions → iş akışı → Enable workflow. Telefondan da
yapılabiliyor.

Haber metinleri kaynakların kendisine ait; burada yalnız başlık, kısa alıntı
(çevirisi) ve bağlantı var.

Bu klasör ana projedeki `ais_depo.py` ile üretilir, elle değiştirme.
