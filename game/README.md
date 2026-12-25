## Yeni ağaclar

- Çinar, enliyarpaq ağac, şam və xurma palması (10–12.5 m), real budaqlar, qabıq və yarpaq teksturaları.
- v22: salxım söyüd, külək, nazik budaqlar və kök, günəşdə yarpaq işıqlanması, 1024 px yarpaq teksturaları; ağac uzaqdan yaxına forma dəyişmir.
- Model: `src/world/TreeModels.js`; teksturalar: `python3 tools/bake_trees.py`.
- Uzaq bloklarda sadələşdirilmiş model işləyir. Real telefonda görünüş və FPS hələ yoxlanmayıb.

# LAND OF FIRE — v0.9.0 (oyunçu HUD-u); əvvəlki başlıq: v0.4.1 (Mərhələ 0 + 1 + 2, skinli personaj modeli, geniş səkilər və səki obyektləri, NPC sistemi + realizm yeniləməsi)

HTML5 / JavaScript / Three.js (pinned **0.160.0**) açıq dünya oyunu. Android brauzerində test üçün hazırlanıb.

## Yumruq döyüşü

- Düymələr: VUR (F), GÜCLÜ (G), QORU (Q, basılı saxla). Ardıcıl VUR: düz → çarpaz → yan zərbə (kombo).
- GÜCLÜ zərbə yıxır və müdafiəni qırır. Zərbələr güc (sarı zolaq) sərf edir.
- NPC-lərin təxminən 45%-i qarşılıq verir (yumruq atır, qorunur, dövrə vurur), qalanları qaçır. Ətrafdakılar qaçır və ya baxır.
- Canı bitən NPC huşunu itirir, ~25 san sonra qalxıb qaçır. Sənin canın bitəndə «HƏLAK OLDUN».
- TƏPİK (R): uzağa itələyir, müdafiəni qırır. Döyüşdə ATLA düyməsi YAYIN olur.
- Zərbə gəlməzdən dərhal əvvəl QORU bassan rəqib sərsəmləyir, növbəti zərbən güclü olur.
- Güclü zərbədə qısa donma, nokautda yavaş çəkiliş. Rəqibin yanındakılar köməyə gələ bilər (ən çox 3 nəfər).
- Ayarlar: `config/game.config.js` → `combat`.

## Asqı sistemi və yaxın kamera

- Kuzov yaylar üzərindədir: qazda burnu qalxır, tormozda yatır, döngədə kənara əyilir, sonra yellənib sakitləşir; səkiyə çıxanda və zərbədə atılır. Təkərlər yerdə qalır.
- 5 pilləli avtomat sürət qutusu: sürət dəyişəndə kuzov silkələnir, mühərrik səsi pilləyə uyğundur. Təkər cığıltısı, səkiyə çıxanda asqı zərbəsi və kameranın silkələnməsi.
- Hər təkər yolu ayrıca hiss edir: bir tərəf səkiyə çıxanda maşın əyilir, o təkər qalxır.
- Yaxındakı trafik maşınları da yaylar üzərindədir.
- Tormozda maşın döngəyə daha kəskin girir, qazda zəifləyir; çox əyiləndə tutum azalır. Zədəli maşın daha çox yellənir.
- Sükan ağırlıqlıdır (maşın dönməyə bir az gec başlayır). Sərtlik və əyilmə: `config/game.config.js` → `driving.suspension` və `driving.springs`.
- Kamera: piyada 5.5 → 3.6 m, maşında 8 → 5.6 m; sürət artanda cəmi bir az geri çəkilir.

## v0.9.0: oyunçu HUD-u

- Yuxarı sağ: əldəki əşya (boş əl = yumruq), oyun saatı, zireh (yalnız varsa), can, pul (`$00000000`).
- Aşağı sağ: rayona girəndə rayonun adı, maşına minəndə maşının adı.
- Can: maşın vuranda, sərt qəzada və hündürdən düşəndə azalır. 20%-dən aşağı yanıb-sönür. Sıfır olanda «HƏLAK OLDUN», sonra başlanğıc meydanında dirilmə (pul varsa $100 tutulur).
- Pul: `game.stats.addMoney(500)`, `game.stats.spend(100)`. Zireh: `game.stats.addArmor(100)`. Yeni silah ikonu: `src/ui/icons.js`, sonra `game.stats.weapon = 'id'`.
- FPS və koordinatlar gizlidir, yuxarıdakı **FPS** düyməsi ilə açılır.
- Şriftlər: Archivo Black və Cardo (SIL OFL, `assets/fonts/`).

## v0.8.0: maşın sürmək

- Doğulma yerinin yanında qırmızı sedan gözləyir; dayanan və ya yavaş gedən istənilən NPC maşınına da minmək olar. **E** ilə min / düş.
- Telefonda: joystik sükan, **QAZ**, **ƏYLƏC** (dayandıqdan sonra geri), **ƏL ƏYL.** (drift), **DÜŞ**. Kompüterdə: WASD, Space = əl əyləci, E. Gamepad: RT/LT, A, X/Y.
- Divar və maşın toqquşmaları, zədə zolağı (zədə gücü azaldır), spidometr, mühərrik və zərbə səsi, sürüş kamerası.
- Trafik və piyadalar sürülən maşını görür. Binaların yanında dayanan bəzək maşınları sürülmür.

## v0.7.0: mühərrik yeniləməsi

- **Render**: ACES tone mapping, gradient səma və günəş diski, günəşin gün ərzində hərəkəti, oyunçunu izləyən sabit kölgə qutusu, keyfiyyət dəyişəndə kölgələrin düzgün açılması.
- **Yaddaş / yükləmə**: chunk həndəsəsi Web Worker-də qurulur (worker işləməsə əsas axında); normal/rəng Int8/Uint8 (təpə başına 36 → 18 bayt); GPU-ya yükləndikdən sonra CPU nüsxəsi silinir; ortaq həndəsənin səhvən silinməsi düzəldildi.
- **Mobil**: dinamik rezolyusiya (60–100%), ondan sonra keyfiyyət enir; tam ekran + üfüqi kilid düyməsi; ekran sönmür; WebGL konteksti itəndə şəhər yenidən qurulur.
- **Fizika**: yeyin hərəkətdə divardan keçməmə; sürətli spatial hash; dinamik qutu və çəlləklər (itələmək, maşınla vurmaq, E ilə təpik).
- **Kamera**: çiyin üstü baxış, sprintdə geniş FOV, arxaya yumşaq qayıtma, enmə və zərbə silkələnməsi, divar yoxlaması bir neçə şüa ilə.
- **Input**: gamepad, siçan kilidi (kompüter), joystiki halqadan xeyli kənara çəkəndə sprint, fokus itəndə düymələrin ilişməməsi.

Three.js ilə vizual görünüş və real telefonda FPS hələ yoxlanmayıb.

## Android-də test

ES modulları `file://` ilə işləmir, ona görə layihə HTTP ilə açılmalıdır. Üç yol:

1. **Netlify Drop** (ən asan): ZIP-i açın, qovluğu https://app.netlify.com/drop səhifəsinə atın, verilən linki telefonda Chrome-da açın.
2. **GitHub Pages**: qovluğun məzmununu repoya yükləyin, Pages-i aktiv edin.
3. **Termux**: `pkg install python`, ZIP-i açın, qovluqda `python -m http.server 8080`, Chrome-da `http://localhost:8080`.

İnternet lazımdır (Three.js CDN-dən yüklənir). Oflayn üçün `three@0.160.0` paketini `vendor/three/` içinə qoyun (`build/three.module.js` və `examples/jsm/` olmalıdır); `index.html` onu avtomatik seçir.

Telefonu üfüqi tutun. Sol yarı: joystick. Sağ yarı: kamera. Düymələr: ATLA, QAÇ (aç/bağla), E (hələlik boş). Yuxarı sağ: «Keyfiyyət» (Low/Medium/High). FPS aşağı düşərsə avtomatik endirilir.

Kompüterdə: WASD/oxlar, Space, Shift, siçanı sürüşdürərək kamera.

## Arxitektura

| Qovluq | Rol |
|---|---|
| `src/engines/rendering/` | `RenderingEngine` interfeysi, `ThreeRenderingEngine`, test üçün `NullRenderingEngine` |
| `src/engines/physics/` | `PhysicsEngine` interfeysi, `SimplePhysicsEngine` (AABB hash, xarakter hərəkəti, raycast) |
| `src/core/` | `Game` (kompozisiya kökü), `GameLoop` (fixed step + interpolyasiya), `EventBus` |
| `src/world/` | `City` (rayon xəritəsi, yol enləri, səki enləri, relyef), `Districts` (hər rayonun generatoru), `StreetFurniture` (səki obyektləri: zibil qabı, avtobus dayanacağı, karton qutular, hidrant, skamya), `Buildings` (bina/landmark həndəsəsi), `WorldData` (ümumi giriş), `ChunkManager` (axın, LOD, unload) |
| `src/player/`, `src/animation/` | `PlayerController`, `ThirdPersonCamera`, `ModelRig` (skinli glTF personaj), ehtiyat kimi prosedural `CharacterRig` |
| `src/ai/` | **NPC sistemi**: `RoadNetwork` (yol qrafı, zolaqlar, svetoforlar), `PedNetwork` (səki/keçid qrafı), `VehicleAI`, `PedestrianAI`, `NpcSystem` (spawn/despawn, toqquşmalar), `NpcRenderer` (maşın, piyada, svetofor lampaları) |
| `src/ui/`, `src/systems/` | `TouchControls`, `Hud`, `InputSystem` |
| `config/` | bütün say/parametrlər (personaj modeli: `player.model`, piyada modeli: `npc.model`) |
| `assets/characters/` | `hero.glb` (əsas personaj, 9 152 triangle, teksturalı; `tools/build_hero.py` ilə qurulur), `player.glb` (piyadalar), `source/hero.obj` (redaktə üçün, quad + triangle) |

Yalnız `ThreeRenderingEngine.js` və `index.html` Three.js-i tanıyır (test bunu yoxlayır). Gameplay yalnız interfeyslərlə danışır; handle-lar qeyri-şəffaf tam ədədlərdir.

Digər mühərrikə keçid: yeni sinfi `RenderingEngine` / `PhysicsEngine` ilə uyğunlaşdırıb `main.js`-də dəyişmək kifayətdir. Unity/Unreal/Godot-ya keçid üçün **yenidən yazılmalı olanlar**: bütün `engines/*`, `ui/*`, `CharacterRig` (skinned model ilə əvəzlənməli), `ChunkManager`-in mesh qurma hissəsi. Saxlanıla bilənlər (məntiq/data): `WorldData`, `config/`, `PlayerController` məntiqi, `GameLoop`, sonrakı mərhələlərdə missiya/maşın spesifikasiyaları.

## Testlər

```
npm test         # avtomatik testlər (Node 18+)
npm run check    # sintaksis yoxlaması
```

## Məlum məhdudiyyətlər (v0.2.0-dan, hələ də keçərlidir)

- Üç mərhələ real Three.js ilə **cihazda hələ yoxlanmayıb**: yalnız məntiq Node-da, DOM/toxunuş isə Chrome-da Three.js stub ilə test edilib. Vizual görünüşü və real FPS-i telefonunuzda yoxlamaq lazımdır.
- Teksturalar yoxdur, materiallar rəngli vertex-colour-dur (PBR teksturalar Mərhələ 7).
- Personaj primitivlərdən qurulub, yeriş animasiyası prosedural; skinned model sonra.
- Ağac toqquşması qutu ilə, maşın/NPC/səs/qapı yoxdur (sonrakı mərhələlər).
- Kamera yalnız statik toqquşmaları (bina, ağac) nəzərə alır.


## Şəhər xəritəsi (v0.3)

9x9 blok (hər blok 120 m, cəmi ~1 km²), şimal = -Z. Bütün yollar 12–30 m enindədir (küçə 12–16 m, prospekt 22–30 m), zebra keçidləri, ikiqat sarı xətt, zolaq xətləri, svetoforlar və küçə lampaları var; yol kənarında park olunmuş maşınlar (Nyu-York rayonunda taksilər).

| Rayon | İlham | Əsas elementlər |
|---|---|---|
| Sahil bulvarı (şimal) | Bakı Dənizkənarı Milli Park | dəniz divarı, palmalar, fəvvarə meydanı, Baku Eye tipli lövhəli çarx |
| Köhnə Şəhər | İçərişəhər | dar küçələr, qum daşı evlər, günbəzlər, qala divarı və qapılar, Qız Qalası |
| Nizami | Bakı əhəngdaşı küçələri | 5–7 mərtəbəli həyətli bloklar, balkonlar, mansard damlar |
| Alov Qüllələri | Flame Towers | üç «alov» qüllə, meydan, park |
| Midtown | Manhetten | setback göydələnlər, Empire State / Chrysler tacları, su çənləri |
| Times Square (spawn) | Nyu-York | bilbordlu qüllələr, qırmızı pilləkən |
| Central Park, Brownstone | Nyu-York | göl, daşlar, bayır yolları; kərpic sıra evlər, eyvan pilləkənləri |
| Berlin | Blockrand | həyətli perimetr bloklar, eyni qarnız hündürlüyü, kirəmit damlar, Tiergarten, Brandenburg qapısı, TV qüllə |
| Şərq | Sovet panel yaşayış massivləri | uzun panel bloklar, rəngli panellər, uşaq bağçası |
| Hökumət Evi | Bakı | simmetrik daş bina, qüllə, bayraq dirəyi |

Hər çanaq `seed` və koordinatdan deterministik yaranır. `node tools/dump-preview.mjs -1 1 -1 1 out.json 0` oyunun həndəsəsini JSON kimi çıxarır (oflayn önizləmə üçün).


## Səkilər və səki obyektləri (v0.3.1)

**Geniş səkilər.** Səki eni `src/world/City.js` içindəki `SIDEWALK` cədvəlindən gəlir (bina sahəsi səkidən sonra başlayır). v0.3.0-a nisbətən təxminən 1,6 dəfə genişləndi:

| Rayon | Əvvəl | İndi |
|---|---|---|
| Times Square | 5 m | 9 m |
| Midtown, Müasir (şüşə qüllələr) | 5 m | 8 / 8,5 m |
| Nizami, Berlin, Brownstone, Şərq, Hökumət Evi, Pariser, Alov Qüllələri | 4 m | 7 m |
| Parklar (Central Park, Tiergarten, təpə parkı) | 3 m | 5,5 m |
| Sahil bulvarı | 3 m | 5 m |
| Köhnə Şəhər | 2,5 m | 4,5 m |

Şəhərin kənarında, yolu olmayan tərəfdə geniş səki salınmır (orada 2 m). Binalar kiçilmiş sahəyə sığsın deyə Nizami, Midtown və Müasir rayonlarında bloklar bir az daha kiçik hissələrə bölünür.

**Səki obyektləri** (`StreetFurniture.js`, hər yerdə `seed`-dən deterministik; hamısının toqquşması var, kamera onlara dəyir):

| Obyekt | Təsvir |
|---|---|
| Zibil qabı | 3 növ: yaşıl dairəvi qab, polad səbət, ikili təkrar emal qabı (mavi + sarı). Bəziləri dolu, bəzilərinin yanında zibil torbası və ya karton qutular olur |
| Avtobus dayanacağı | Dam, şüşə divar, skamya, işıqlı reklam lövhəsi, mavi dayanacaq nişanı, kənar boyu sarı toxunma zolağı. Yalnız 14 m və daha geniş küçələrdə, səki ≥ 5,5 m olan yerdə, bir blokda ən çoxu 2 ədəd; Köhnə Şəhərdə yoxdur |
| Karton qutular | 1–4 qutu yığını (bəziləri üst-üstə, lentli), bəzən yerə sərilmiş yastı karton. Çox vaxt bina divarının dibində, bəzən səkinin ortasında |
| Yanğın hidrantı | Qırmızı, kənar boyu |
| Skamya | Oturacaq küçəyə baxır, söykənəcək binaya |

Qaydalar: hər kəsişmənin yanında 9 m kənar boş qalır (piyada keçidləri, svetoforlar), obyektlər ağaclarla, lampalarla, binalarla və bir-biri ilə üst-üstə düşmür, spawn meydançası (Times Square) təmizdir. Sıxlıq rayona görə `Districts.js` içindəki `LIFE` cədvəlindədir (zibil qabları arası məsafə, dayanacaq ehtimalı, 100 m-ə düşən qutu/hidrant/skamya sayı). Bütün şəhərdə təxminən 1200 zibil qabı, 60 avtobus dayanacağı, 430 karton yığını, 130 hidrant və 100 skamya var.

Obyektlər yalnız ən yaxın LOD 0 çanaqlarda çəkilir (lampa və maşınlar kimi), toqquşmalar isə bütün yüklənmiş çanaqlarda aktivdir. E düyməsi hələ də boşdur, obyektlərlə qarşılıqlı əlaqə (məsələn, qutuları itələmək) sonrakı mərhələdir.


## Personaj modeli (v0.3.2)

Oyun `assets/characters/player.glb` modelini işlədir (skinli, 20 sümüklü humanoid; klipler: `Idle_Breathing`, `Walk_Loop`, `Run_Loop`). Model yüklənənə qədər köhnə primitiv personaj görünür, sonra avtomatik dəyişir. Fayl tapılmasa və ya klipləri çatmasa, primitiv personaj qalır və konsola xəbərdarlıq yazılır (oyun həmişə oynana bilir).

**Necə işləyir.** `ModelRig` (mühərrikdən asılı deyil) oyun vəziyyətini kliplə əlaqələndirir, `ThreeRenderingEngine` isə modeli yükləyib `AnimationMixer` ilə oynadır:

| Vəziyyət | Klip |
|---|---|
| Dayanır, yerə enir | `Idle_Breathing` |
| Yeriyir | `Walk_Loop`, sürəti real yer sürətinə uyğun (ayaqlar sürüşmür) |
| Qaçır | `Run_Loop`, sürətə uyğun |
| Sprint | `Run_Loop`, daha sürətli |
| Tullanma, düşmə | Faylda tullanma klipi yoxdur, ona görə qaçışın ən geniş addım duruşu saxlanır |

Bütün parametrlər `config/game.config.js` → `player.model` içindədir: ölçü (`height` / `nativeHeight`), fırlatma (fayl Z-up və -Y-ə baxır, oyun Y-up və +Z), klip adları, klipin ayaq sürüşməsiz sürəti (`clipSpeed`) və hava duruşu (`airPose`). Başqa model qoymaq üçün faylı əvəz edib bu dəyərləri uyğunlaşdırmaq kifayətdir; `tests/character.test.mjs` faylın klip adlarını və ölçüsünü konfiqlə yoxlayır.

**Orijinal fayla edilən düzəlişlər** (`python3 tools/fix_character_glb.py`, orijinal `assets/characters/source/player_original.glb`-dir):

1. Çəkmələrin burnu arxaya baxırdı, hər çəkmə öz şaquli oxu ətrafında 180° çevrildi.
2. Skelet T-duruşunda bağlanıb, amma klipler aşağı sallanan qollar üçün yazılıb, qollar yeriş zamanı yana uzanmış qalırdı. Qolun bütün açarlarına «qolu aşağı sal» fırlanması əlavə edildi, yelləmə indi bədənin önündə/arxasında olur.
3. Dirsək açarları qolun öz oxu ətrafında burulma idi (əyilmə görünmürdü), irəliyə dirsək əyilməsinə çevrildi.
4. İki pencək yaxalığı (lapel) qol sümüyünə bağlıydı və qol yellənəndə başın yanına qalxırdı, sinə sümüyünə (`Chest`) bağlandı.

Model yalnız təpə rəngləri daşıyır (material, normal və tekstura yoxdur): oyun ona bir ortaq, yastı kölgələnmiş təpə-rəng materialı verir (qalan dünya ilə eyni üslub). Fayl ~330 KB, ~14 min üçbucaqdır; telefonda real FPS-ə təsirini cihazda yoxlamaq lazımdır.

Məlum məhdudiyyətlər: tullanma/enmə üçün ayrıca klip yoxdur (yuxarıdakı duruş istifadə olunur), kürək üstündəki «çiyin topları» faylın öz həndəsəsidir, və modeli Three.js ilə cihazda hələ görməmişəm: duruşları və istiqaməti faylı CPU-da skinləyib yoxladım, yükləmə kodunu isə saxta Three ilə sınadım.

## NPC sistemi (v0.4.0)

Şəhərdə canlı trafik və izdiham var: maşınlar sağ tərəflə hərəkət edir, piyadalar səkilərlə gəzir və zebra keçidlərindən keçir. Hər şey `src/ai/` altındadır, mühərrikdən asılı deyil (yalnız `NpcRenderer` `RenderingEngine` interfeysindən istifadə edir).

**Maşın beyni (`VehicleAI`)** — üç qat:
- *Marşrut*: 8x8 işıqforlu kəsişmə şəbəkəsi, hər yolun eninə görə 1 və ya 2 zolaq. Növbəti dönüşə görə zolaq seçilir (sağa dönüş: kənar zolaq, sola: daxili). Dönüşlər Bezier əyriləridir, sola dönüşlər küncü kəsir ki, qarşıdan gələn sola dönənlər toqquşmasın.
- *Qavrama* (saniyədə 15 dəfə): svetofor (sarı işıqda «dilemma» qərarı: rahat dayana bilirsə dayanır, yoxsa keçir), qabaqdakı maşın, yolu kəsən maşınlar (qaydalar: qutunun içindəkilər birinci, sola dönən hamıya yol verir, qalanında vaxt hesabı), piyadalar (növbəti 1 saniyədəki mövqeyi ilə), oyunçu, və **«qutunu bağlama»** qaydası: çıxış zolağı və ya zebra dolu olsa kəsişməyə girmir.
- *İdarəetmə*: hər tick-də IDM (Intelligent Driver Model). Hər sürücünün xarakteri var: sürət, məsafə, reaksiya vaxtı (yaşıl yananda yerindən tərpənmə gecikməsi), aqressivlik. Piyada/oyunçu yoldan getmirsə siqnal verir (`npc:horn` hadisəsi). Uzun müddət ilişərsə səbr qaydası, görünməyəndə isə təmizlənmə işləyir.

**Piyada beyni (`PedestrianAI`)**: `WALK, WAIT, CROSS, IDLE, WATCH, FLEE, DOWN` vəziyyətləri. Hədəfə doğru səki qrafında gəzir, sağ tərəfi saxlayır, digərlərindən və oyunçudan yan keçir. Zebrada piyada siqnalını gözləyir (yaşıl qalan vaxt keçmək üçün kifayət etmirsə qaçaraq keçir); qanunu pozanlar (~20%) yalnız yaxınlaşan maşın yoxdursa qırmızıda keçir. Üstünə maşın gələndə qaçır, oyunçu sprintlə üstünə gələndə qaçır və ya baxıb dayanır, maşın vursa yıxılıb bir azdan qalxır (`npc:ped-hit`). Oyunçunu maşın vursa geri itələnir (`player:hit`).

**Svetoforlar**: hər kəsişmənin öz dövrü var (15 s yaşıl, 3 s sarı, 2 s hamısı qırmızı; oxlar yarım dövr fərqlidir). Lampalar dinamikdir (3 instanced mesh, yalnız işıq dəyişəndə yenilənir).

**Büdcə** (`config.npc`): low 12 maşın / 22 piyada, medium 20 / 38, high 32 / 64. Yalnız ən yaxın piyadalar (5/8/14) animasiyalı glTF modelidir (`player.glb`-nin tonlanmış nüsxələri, `loadModelTemplate` + `instantiateModel`), qalanları ucuz kapsul impostorlardır. NPC-lər oyunçunun ətrafında 35-105 m (piyada) və 60-170 m (maşın) halqasında, kameranın baxış konusundan kənarda yaranır.

**Test**: `tests/npc.test.mjs` (11 test: yol qrafının bütövlüyü, svetofor qaydaları, 5 dəqiqəlik simulyasiya: qırmızıda keçən yox, NaN yox, ilişən yox, piyada vurulması ≤3, Game inteqrasiyası, render obyekti sızıntısı yoxdur). 600 saniyəlik simulyasiyada orta NPC yeniləmə xərci ≈0.2 ms/tick (masaüstü).

**Məlum məhdudiyyətlər**: maşın modelləri sadə qutulardır (təkər fırlanmır, dönüş siqnalı yoxdur); NPC maşınlarını oyunçu sürə bilmir; piyadalar yalnız 8x8 yol şəbəkəsinin içində gəzir; gecə rejimi/farlar yoxdur; səs yoxdur (siqnal yalnız hadisədir); brauzerdə təkrar vizual yoxlama aparılmayıb (yalnız Node-da başsız test), real telefonda FPS-i yoxlayın və lazım olsa `config.npc.quality` rəqəmlərini azaldın.

### Realizm yeniləməsi (v0.4.1)

Yeni sistem əlavə edilməyib, mövcud NPC davranışları dəqiqləşdirilib:
- **Maşınlar**: yumşaq sürətlənmə/əyləc (jerk limiti; real təhlükədə ani əyləc qalır), zolaq daxilində yüngül yana sürüşmə, hər sürücünün sürəti zamanla azca dəyişir. Əyləcdə burun enir, dönüşdə gövdə yana əyilir (`setTransform`-a `order: 'YXZ'` əlavə olundu). Kənarda gözləyən və ya keçən piyada olduqda maşın əvvəlcədən yavaşlayır (`caution`). Yaşıl işıqda qabaqdakı maşın tərpənmirsə sabırsız sürücü siqnal verir.
- **Piyadalar**: yola çıxmazdan əvvəl hər iki tərəfə baxır (0,4-1,3 s gecikmə) və yaxınlaşan sürətli maşın varsa gözləyir; bir-birinin trayektoriyasını əvvəlcədən hesablayıb yan keçir (sağ tərəf üstünlüyü); izdihamda yavaşlayır. ~22% telefona baxır (gec reaksiya verir, az yan keçir), ~10% yavaş yeriyir, yeriş sürəti dəyişir, səkidə ara-sıra dayanıb baxır. Siqnala (`npc:horn`) 14 m-də olanlar reaksiya verir (yolda olan qaçır, qalanları dönüb baxır); yanından sürətli maşın keçəndə diksinirlər.
- Test: 4 yeni test (jerk/əyilmə/zolaq, baxıb keçmə, siqnal reaksiyası, ehtiyatlı yaxınlaşma). 6 seed ilə 15 dəqiqəlik simulyasiyada kilidlənmə yoxdur, qırmızıda keçən yoxdur.
