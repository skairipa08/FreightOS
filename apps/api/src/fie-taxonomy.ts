export const TAXONOMY_VERSION = '2.0.0';

export interface CommodityEntry {
  code: string;
  category: string;
  categoryCode: string;
  subcategory: string;
  label: string;
  keywords: string[];
  synonyms: string[];
  handlingHint?: string;
}

export interface ClassificationResult {
  code: string;
  categoryCode: string;
  category: string;
  subcategory: string;
  label: string;
  source: 'DICTIONARY_EXACT' | 'DETERMINISTIC_RULE' | 'UNKNOWN';
  taxonomyVersion: string;
  dictionaryRevision?: number;
}

export interface DictionaryOverride {
  term: string;
  productCode?: string | null;
  product: string;
  revision: number;
}

export function normalizeTr(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .replaceAll('İ', 'i')
    .replaceAll('I', 'ı')
    .toLocaleLowerCase('tr')
    .replace(/[\u0307]/g, '')
    .replace(/[^a-zçğıöşü0-9]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const RAW_TAXONOMY: Array<Omit<CommodityEntry, 'label'>> = [
  // 1. Zeytinyağı (6)
  { code: 'ZEYTINYAGI.SIZMA', categoryCode: 'ZEYTINYAGI', category: 'Zeytinyağı', subcategory: 'Natürel sızma zeytinyağı', keywords: ['naturel sizma', 'sizma zeytinyagi', 'extra virgin'], synonyms: ['ev zeytinyagi', 'soguk sikim zeytinyagi'] },
  { code: 'ZEYTINYAGI.NATUREL', categoryCode: 'ZEYTINYAGI', category: 'Zeytinyağı', subcategory: 'Natürel birinci zeytinyağı', keywords: ['naturel zeytinyagi', 'birinci zeytinyagi'], synonyms: ['naturel yag'] },
  { code: 'ZEYTINYAGI.RIVIERA', categoryCode: 'ZEYTINYAGI', category: 'Zeytinyağı', subcategory: 'Riviera zeytinyağı', keywords: ['riviera zeytinyagi', 'riviera'], synonyms: ['yemeklik zeytinyagi'] },
  { code: 'ZEYTINYAGI.RAFINE', categoryCode: 'ZEYTINYAGI', category: 'Zeytinyağı', subcategory: 'Rafine zeytinyağı', keywords: ['rafine zeytinyagi'], synonyms: ['pirina yagi', 'rafine pirina'] },
  { code: 'ZEYTINYAGI.DOKME', categoryCode: 'ZEYTINYAGI', category: 'Zeytinyağı', subcategory: 'Dökme tanker zeytinyağı', keywords: ['dokme zeytinyagi', 'tanker zeytinyagi', 'zeytinyagi'], synonyms: ['zeytin yagi', 'ibc zeytinyagi', 'varil zeytinyagi'], handlingHint: 'FOOD_TANK' },
  { code: 'ZEYTINYAGI.AMBALAJLI', categoryCode: 'ZEYTINYAGI', category: 'Zeytinyağı', subcategory: 'Teneke ve şişe zeytinyağı', keywords: ['teneke zeytinyagi', 'sise zeytinyagi', 'ambalajli zeytinyagi'], synonyms: ['paletli zeytinyagi'] },

  // 2. Zeytin (6)
  { code: 'ZEYTIN.SIYAH', categoryCode: 'ZEYTIN', category: 'Zeytin', subcategory: 'Siyah sofralık zeytin', keywords: ['siyah zeytin', 'sele zeytin', 'gemlik zeytin'], synonyms: ['salamura siyah zeytin'] },
  { code: 'ZEYTIN.YESIL', categoryCode: 'ZEYTIN', category: 'Zeytin', subcategory: 'Yeşil sofralık zeytin', keywords: ['yesil zeytin', 'cizik zeytin', 'kirma zeytin'], synonyms: ['kokteyl zeytin', 'biberli zeytin'] },
  { code: 'ZEYTIN.SALAMURA', categoryCode: 'ZEYTIN', category: 'Zeytin', subcategory: 'Salamura ve varil zeytin', keywords: ['salamura zeytin', 'varil zeytin'], synonyms: ['teneke zeytin'] },
  { code: 'ZEYTIN.YAGLIK', categoryCode: 'ZEYTIN', category: 'Zeytin', subcategory: 'Yağlık taze zeytin', keywords: ['yaglik zeytin', 'taze zeytin', 'hasat zeytin'], synonyms: ['cuval zeytin'] },
  { code: 'ZEYTIN.DOLMA', categoryCode: 'ZEYTIN', category: 'Zeytin', subcategory: 'Dolma ve dilimli zeytin', keywords: ['dilimli zeytin', 'dolma zeytin', 'cekirdeksiz zeytin'], synonyms: ['zeytin ezmesi'] },
  { code: 'ZEYTIN.GENEL', categoryCode: 'ZEYTIN', category: 'Zeytin', subcategory: 'Sofralık zeytin (genel)', keywords: ['zeytin'], synonyms: ['sofralik zeytin'] },

  // 3. Otomotiv ve Mekanik Parçalar (12)
  { code: 'OTOMOTIV.MOTOR', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Motor bloğu ve aksamları', keywords: ['motor blogu', 'silindir kapagi', 'piston', 'krank'], synonyms: ['motor parcasi', 'otomotiv motor'] },
  { code: 'OTOMOTIV.SANZIMAN', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Şanzıman ve aktarma organları', keywords: ['sanziman', 'vites kutusu', 'debriyaj', 'diferansiyel'], synonyms: ['aktarma organi', 'saft'] },
  { code: 'OTOMOTIV.FREN', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Fren sistemleri', keywords: ['fren balatasi', 'fren diski', 'kaliper', 'fren sistemi'], synonyms: ['balata', 'kampana', 'abs modulu'] },
  { code: 'OTOMOTIV.SUSPANSIYON', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Süspansiyon ve direksiyon', keywords: ['amortisor', 'suspansiyon', 'rot', 'salincak', 'direksiyon'], synonyms: ['helezon yay', 'makas'] },
  { code: 'OTOMOTIV.EGZOZ', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Egzoz ve emisyon parçaları', keywords: ['egzoz', 'katalizor', 'partikul filtresi', 'dpf', 'susturucu'], synonyms: ['egzoz borusu'] },
  { code: 'OTOMOTIV.LASTIK_JANT', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Lastik ve jant', keywords: ['lastik', 'kamyon lastigi', 'oto lastik', 'jant'], synonyms: ['celik jant', 'aluminyum jant', 'dis lastik'] },
  { code: 'OTOMOTIV.KAROSER', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Karoser ve kaporta', keywords: ['kaporta', 'tampon', 'camurluk', 'karoser', 'kaput'], synonyms: ['yan ayna', 'kapi saci'] },
  { code: 'OTOMOTIV.FILTRE_KAYIS', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Filtre, kayış ve conta', keywords: ['yag filtresi', 'hava filtresi', 'triger', 'v kayisi', 'conta'], synonyms: ['filtre seti', 'kece'] },
  { code: 'OTOMOTIV.RULMAN', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Rulman ve yataklama', keywords: ['rulman', 'bilya', 'yataklama', 'burc'], synonyms: ['konik rulman', 'aks rulmani'] },
  { code: 'OTOMOTIV.DISLI_MIL', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Dişli, mil ve hidrolik parça', keywords: ['disli', 'krank mili', 'kam mili', 'reduktor', 'hidrolik piston'], synonyms: ['mekanik parca', 'cnc parca', 'tornalanmis parca'] },
  { code: 'OTOMOTIV.ELEKTRIK', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Otomotiv elektrik ve far', keywords: ['far', 'stop lambasi', 'mars motoru', 'alternator', 'kablo demeti'], synonyms: ['oto elektrik', 'sensor'] },
  { code: 'OTOMOTIV.YEDEK_GENEL', categoryCode: 'OTOMOTIV', category: 'Otomotiv ve mekanik parçalar', subcategory: 'Otomotiv yedek parça (genel)', keywords: ['yedek parca', 'otomotiv', 'oto parca', 'ticari arac parcasi'], synonyms: ['oem parca', 'yan sanayi parca'] },

  // 4. Makine ve Ekipman (10)
  { code: 'MAKINE.CNC', categoryCode: 'MAKINE', category: 'Makine ve ekipman', subcategory: 'CNC ve takım tezgâhları', keywords: ['cnc', 'torna', 'freze', 'tezgah', 'abkant'], synonyms: ['lazer kesim makinesi'] },
  { code: 'MAKINE.TARIM', categoryCode: 'MAKINE', category: 'Makine ve ekipman', subcategory: 'Tarım makineleri ve ekipmanı', keywords: ['traktor', 'bicerdover', 'pulluk', 'tarim makinesi', 'mibzer'], synonyms: ['romork tarim', 'sulama makinesi'] },
  { code: 'MAKINE.IS_MAKINESI', categoryCode: 'MAKINE', category: 'Makine ve ekipman', subcategory: 'İş makineleri ve yedekleri', keywords: ['ekskavator', 'loder', 'forklift', 'vinc', 'is makinesi'], synonyms: ['dozer', 'bekoloder', 'platform'] },
  { code: 'MAKINE.KOMPRESOR', categoryCode: 'MAKINE', category: 'Makine ve ekipman', subcategory: 'Kompresör ve pnömatik', keywords: ['kompresor', 'hava tanki', 'pnomatik'], synonyms: ['vidali kompresor'] },
  { code: 'MAKINE.POMPA_VANA', categoryCode: 'MAKINE', category: 'Makine ve ekipman', subcategory: 'Endüstriyel pompa ve vana', keywords: ['pompa', 'vana', 'hidrofor', 'dalgic pompa'], synonyms: ['sanayi vanasi', 'flans'] },
  { code: 'MAKINE.JENERATOR', categoryCode: 'MAKINE', category: 'Makine ve ekipman', subcategory: 'Jeneratör ve güç üniteleri', keywords: ['jenerator', 'guc unitesi', 'dizel jenerator'], synonyms: ['ups unitesi'] },
  { code: 'MAKINE.KONVEYOR', categoryCode: 'MAKINE', category: 'Makine ve ekipman', subcategory: 'Konveyör ve taşıma sistemleri', keywords: ['konveyor', 'bant sistemi', 'elevatör', 'elevator'], synonyms: ['hat ekipmani'] },
  { code: 'MAKINE.KALIP', categoryCode: 'MAKINE', category: 'Makine ve ekipman', subcategory: 'Endüstriyel kalıp ve fikstür', keywords: ['kalip', 'enjeksiyon kalibi', 'sac kalibi', 'fikstur'], synonyms: ['pres kalibi'] },
  { code: 'MAKINE.TEKSTIL_GIDA', categoryCode: 'MAKINE', category: 'Makine ve ekipman', subcategory: 'Tekstil ve gıda üretim makineleri', keywords: ['dokuma makinesi', 'dikis makinesi', 'dolum makinesi', 'paketleme makinesi'], synonyms: ['gida makinesi', 'tekstil makinesi'] },
  { code: 'MAKINE.GENEL', categoryCode: 'MAKINE', category: 'Makine ve ekipman', subcategory: 'Sanayi makinesi ve aksamı', keywords: ['makine', 'ekipman', 'sanayi ekipmani', 'fabrika ekipmani'], synonyms: ['hidrolik unite', 'otomasyon ekipmani'] },

  // 5. Elektronik ve Elektrik (10)
  { code: 'ELEKTRONIK.KABLO', categoryCode: 'ELEKTRONIK', category: 'Elektronik ve elektrik', subcategory: 'Enerji ve data kabloları', keywords: ['kablo', 'fiber optik', 'bakir kablo', 'enerji kablosu'], synonyms: ['kablo makarasi'] },
  { code: 'ELEKTRONIK.TRAFO', categoryCode: 'ELEKTRONIK', category: 'Elektronik ve elektrik', subcategory: 'Trafo ve şalt malzemesi', keywords: ['trafo', 'transformator', 'salt', 'salter', 'kesici'], synonyms: ['yuksek gerilim', 'orta gerilim'] },
  { code: 'ELEKTRONIK.PANO', categoryCode: 'ELEKTRONIK', category: 'Elektronik ve elektrik', subcategory: 'Elektrik panosu ve otomasyon', keywords: ['elektrik panosu', 'dagitim panosu', 'plc', 'inverter'], synonyms: ['otomasyon panosu'] },
  { code: 'ELEKTRONIK.BEYAZ_ESYA', categoryCode: 'ELEKTRONIK', category: 'Elektronik ve elektrik', subcategory: 'Beyaz eşya ve iklimlendirme', keywords: ['buzdolabi', 'camasir makinesi', 'bulasik makinesi', 'klima', 'beyaz esya'], synonyms: ['kombi', 'ankastre', 'derin dondurucu'] },
  { code: 'ELEKTRONIK.GUNES', categoryCode: 'ELEKTRONIK', category: 'Elektronik ve elektrik', subcategory: 'Güneş paneli ve yenilenebilir', keywords: ['gunes paneli', 'solar panel', 'fotovoltaik', 'ges'], synonyms: ['solar inverter'] },
  { code: 'ELEKTRONIK.BATARYA', categoryCode: 'ELEKTRONIK', category: 'Elektronik ve elektrik', subcategory: 'Batarya, akü ve enerji depolama', keywords: ['aku', 'batarya', 'lityum pil', 'pil'], synonyms: ['enerji depolama'], handlingHint: 'ADR_CHECK' },
  { code: 'ELEKTRONIK.AYDINLATMA', categoryCode: 'ELEKTRONIK', category: 'Elektronik ve elektrik', subcategory: 'LED ve aydınlatma sistemleri', keywords: ['aydinlatma', 'led', 'armatur', 'projektor'], synonyms: ['sokak lambasi'] },
  { code: 'ELEKTRONIK.YARI_ILETKEN', categoryCode: 'ELEKTRONIK', category: 'Elektronik ve elektrik', subcategory: 'Elektronik kart ve yarı iletken', keywords: ['devre karti', 'pcb', 'yari iletken', 'cip', 'mikrodenetleyici'], synonyms: ['elektronik komponent'] },
  { code: 'ELEKTRONIK.SUNUCU', categoryCode: 'ELEKTRONIK', category: 'Elektronik ve elektrik', subcategory: 'Bilişim, sunucu ve ağ donanımı', keywords: ['sunucu', 'server', 'bilgisayar', 'laptop', 'monitor', 'modem', 'rack kabin'], synonyms: ['ag ekipmani', 'it donanim'] },
  { code: 'ELEKTRONIK.GENEL', categoryCode: 'ELEKTRONIK', category: 'Elektronik ve elektrik', subcategory: 'Elektrikli cihaz ve elektronik', keywords: ['elektronik', 'elektrik malzemesi', 'televizyon', 'kucuk ev aleti'], synonyms: ['elektrik urunu'] },

  // 6. Kimyasallar ve Plastik (10)
  { code: 'KIMYA.ENDUSTRIYEL', categoryCode: 'KIMYA', category: 'Kimyasallar ve plastik', subcategory: 'Endüstriyel kimyasallar', keywords: ['endustriyel kimyasal', 'kostik', 'sodyum', 'asit', 'baz'], synonyms: ['kimyasal hammadde'], handlingHint: 'ADR_CHECK' },
  { code: 'KIMYA.BOYA_VERNIK', categoryCode: 'KIMYA', category: 'Kimyasallar ve plastik', subcategory: 'Boya, vernik ve kaplama', keywords: ['boya', 'vernik', 'astar', 'epoksi', 'tiner'], synonyms: ['toz boya', 'insaat boyasi'] },
  { code: 'KIMYA.GUBRE', categoryCode: 'KIMYA', category: 'Kimyasallar ve plastik', subcategory: 'Gübre ve bitki koruma', keywords: ['gubre', 'ure', 'nitrat', 'fosfat', 'pestisit'], synonyms: ['tarim ilaci', 'sivi gubre'] },
  { code: 'KIMYA.PLASTIK_GRANUL', categoryCode: 'KIMYA', category: 'Kimyasallar ve plastik', subcategory: 'Plastik hammadde ve granül', keywords: ['granul', 'polietilen', 'polipropilen', 'pvc hammadde', 'masterbatch'], synonyms: ['plastik hammadde', 'pe', 'pp', 'pet'] },
  { code: 'KIMYA.DETERJAN', categoryCode: 'KIMYA', category: 'Kimyasallar ve plastik', subcategory: 'Deterjan ve temizlik ürünleri', keywords: ['deterjan', 'sabun', 'dezenfektan', 'camasir suyu', 'temizlik urunu'], synonyms: ['hijyen urunu'] },
  { code: 'KIMYA.SOLVENT', categoryCode: 'KIMYA', category: 'Kimyasallar ve plastik', subcategory: 'Solvent ve çözücüler', keywords: ['solvent', 'cozucu', 'aseton', 'alkol', 'etanol'], synonyms: ['izopropil'], handlingHint: 'ADR_CHECK' },
  { code: 'KIMYA.RECINE', categoryCode: 'KIMYA', category: 'Kimyasallar ve plastik', subcategory: 'Reçine, silikon ve yapıştırıcı', keywords: ['recine', 'yapistirici', 'silikon', 'poliuretan', 'mastik'], synonyms: ['tutkal'] },
  { code: 'KIMYA.MADENI_YAG', categoryCode: 'KIMYA', category: 'Kimyasallar ve plastik', subcategory: 'Madeni yağ ve gres', keywords: ['madeni yag', 'motor yagi', 'gres', 'hidrolik yag', 'antifriz'], synonyms: ['endustriyel yag'] },
  { code: 'KIMYA.ADR_TEHLIKELI', categoryCode: 'KIMYA', category: 'Kimyasallar ve plastik', subcategory: 'Tehlikeli madde (ADR sınıfı)', keywords: ['adr', 'yanici', 'asindirici', 'patlayici', 'tehlikeli madde'], synonyms: ['hazmat', 'un sinifi'], handlingHint: 'ADR_REQUIRED' },
  { code: 'KIMYA.GENEL', categoryCode: 'KIMYA', category: 'Kimyasallar ve plastik', subcategory: 'Kimyasal ürünler (genel)', keywords: ['kimyasal', 'kimya', 'kozmetik hammadde', 'polimer'], synonyms: ['ibc kimyasal'] },

  // 7. İnşaat ve Yapı Malzemeleri (12)
  { code: 'INSAAT.CIMENTO', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Çimento ve bağlayıcılar', keywords: ['cimento', 'klinker', 'kirec', 'alci'], synonyms: ['portland cimento'] },
  { code: 'INSAAT.BETON', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Hazır beton ve prefabrik', keywords: ['prefabrik', 'beton blok', 'prekast', 'kilit tas', 'bims'], synonyms: ['beton elemani', 'briket'] },
  { code: 'INSAAT.TUGLA', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Tuğla ve gazbeton', keywords: ['tugla', 'gazbeton', 'ytong', 'kiremit'], synonyms: ['duvar blogu'] },
  { code: 'INSAAT.SERAMIK', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Seramik, fayans ve vitrifiye', keywords: ['seramik', 'fayans', 'granit seramik', 'vitrifiye', 'klozet', 'lavabo'], synonyms: ['karo'] },
  { code: 'INSAAT.MERMER', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Mermer, traverten ve doğal taş', keywords: ['mermer', 'traverten', 'granit', 'dogal tas', 'bazalt'], synonyms: ['blok mermer', 'plaka mermer'] },
  { code: 'INSAAT.YALITIM', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Isı, ses ve su yalıtımı', keywords: ['yalitim', 'tasyunu', 'camyunu', 'eps', 'xps', 'membran'], synonyms: ['mantolama', 'izocam'] },
  { code: 'INSAAT.CAM', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Düz cam, ısıcam ve pencere', keywords: ['cam', 'isicam', 'pvc pencere', 'dograma', 'temperli cam'], synonyms: ['cam panel'] },
  { code: 'INSAAT.KERESTE', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Kereste, plywood ve ahşap yapı', keywords: ['kereste', 'plywood', 'osb', 'mdf', 'sunta', 'kalas'], synonyms: ['ahsap yapi', 'parke'] },
  { code: 'INSAAT.ALCIPAN', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Alçıpan ve asma tavan', keywords: ['alcipan', 'asma tavan', 'yapi kimyasali', 'siva', 'harc'], synonyms: ['derz dolgu'] },
  { code: 'INSAAT.BORU', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Altyapı ve tesisat borusu', keywords: ['pvc boru', 'pe boru', 'koruge boru', 'altyapi borusu', 'tesisat'], synonyms: ['su borusu'] },
  { code: 'INSAAT.CATI', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'Çatı paneli ve cephe kaplama', keywords: ['sandvic panel', 'cati paneli', 'kompozit panel', 'cephe kaplama'], synonyms: ['oluklu sac'] },
  { code: 'INSAAT.GENEL', categoryCode: 'INSAAT', category: 'İnşaat ve yapı', subcategory: 'İnşaat malzemesi (genel)', keywords: ['insaat', 'yapi malzemesi', 'hirdavat', 'iskele'], synonyms: ['santiye malzemesi'] },

  // 8. Gıda ve İçecek (12)
  { code: 'GIDA.UN_MAKARNA', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Un, makarna ve irmik', keywords: ['un', 'makarna', 'irmik', 'nisasta'], synonyms: ['bugday unu', 'ekmeklik un'] },
  { code: 'GIDA.SUT', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Süt ve süt ürünleri', keywords: ['sut', 'peynir', 'yogurt', 'tereyagi', 'ayran', 'kaymak'], synonyms: ['sut tozu'], handlingHint: 'COLD_CHAIN' },
  { code: 'GIDA.ET_TAVUK', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Et, tavuk ve deniz ürünleri', keywords: ['kirmizi et', 'tavuk', 'pilic', 'balik', 'sucuk', 'salam'], synonyms: ['et urunu', 'kanatli'], handlingHint: 'COLD_CHAIN' },
  { code: 'GIDA.DONDURULMUS', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Dondurulmuş gıda', keywords: ['dondurulmus', 'donuk gida', 'dondurma', 'frigo gida'], synonyms: ['soguk zincir'], handlingHint: 'FROZEN' },
  { code: 'GIDA.SEKER_CIKOLATA', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Şeker, çikolata ve şekerleme', keywords: ['seker', 'cikolata', 'biskuvi', 'gofret', 'lokum', 'helva'], synonyms: ['sekerleme', 'glikoz'] },
  { code: 'GIDA.KONSERVE', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Konserve, salça ve turşu', keywords: ['konserve', 'salca', 'domates salcasi', 'tursu', 'recel'], synonyms: ['sos', 'ketcap'] },
  { code: 'GIDA.BAHARAT', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Baharat, tuz ve çeşni', keywords: ['baharat', 'tuz', 'biber', 'kimyon', 'kekik', 'sirke'], synonyms: ['cesni'] },
  { code: 'GIDA.ICECEK', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Su, meyve suyu ve meşrubat', keywords: ['icecek', 'su', 'maden suyu', 'meyve suyu', 'mesrubat', 'kola'], synonyms: ['pet su', 'gazoz'] },
  { code: 'GIDA.CAY_KAHVE', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Çay, kahve ve kakao', keywords: ['cay', 'kahve', 'kakao', 'siyah cay'], synonyms: ['kuru cay'] },
  { code: 'GIDA.KURUYEMIS', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Kuru yemiş ve kuru meyve', keywords: ['findik', 'fistik', 'badem', 'ceviz', 'kuru uzum', 'kuru incir', 'kuru kayisi'], synonyms: ['kuruyemis', 'leblebi'] },
  { code: 'GIDA.BITKISEL_YAG', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Bitkisel sıvı yağ ve margarin', keywords: ['aycicek yagi', 'misirozu yagi', 'margarin', 'bitkisel yag', 'kanola yagi'], synonyms: ['sivi yag'] },
  { code: 'GIDA.GENEL', categoryCode: 'GIDA', category: 'Gıda ve içecek', subcategory: 'Kuru gıda ve market ürünleri', keywords: ['gida', 'kuru gida', 'bakkal', 'market', 'gida paleti', 'unlu mamul'], synonyms: ['hizli tuketim', 'fmcg'] },

  // 9. Tarım ve Hayvancılık (12)
  { code: 'TARIM.BUGDAY', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Buğday', keywords: ['bugday', 'durum bugday'], synonyms: ['makarnalik bugday'] },
  { code: 'TARIM.ARPA', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Arpa ve yulaf', keywords: ['arpa', 'yulaf', 'cavdar'], synonyms: ['maltlik arpa'] },
  { code: 'TARIM.MISIR', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Mısır ve tahıl', keywords: ['misir', 'tahil', 'hububat', 'silaj'], synonyms: ['kuru misir', 'tane misir'] },
  { code: 'TARIM.PAMUK', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Pamuk ve balya', keywords: ['pamuk', 'kutlu pamuk', 'pamuk balyasi', 'circiro'], synonyms: ['preseli pamuk'] },
  { code: 'TARIM.AYCICEGI', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Ayçiçeği ve yağlı tohum', keywords: ['aycicegi', 'soya', 'kanola', 'susam', 'yagli tohum'], synonyms: ['cekirdek'] },
  { code: 'TARIM.YAS_MEYVE', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Yaş meyve', keywords: ['elma', 'armut', 'uzum', 'seftali', 'kiraz', 'muz', 'karpuz', 'kavun', 'meyve'], synonyms: ['taze meyve', 'yas meyve'], handlingHint: 'COLD_CHAIN' },
  { code: 'TARIM.YAS_SEBZE', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Yaş sebze', keywords: ['domates', 'salatalik', 'patates', 'sogan', 'biber', 'patlican', 'havuc', 'sebze'], synonyms: ['taze sebze', 'yas sebze'], handlingHint: 'COLD_CHAIN' },
  { code: 'TARIM.NARENCIYE', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Narenciye', keywords: ['portakal', 'limon', 'mandalina', 'greyfurt', 'narenciye'], synonyms: ['turuncgil'], handlingHint: 'COLD_CHAIN' },
  { code: 'TARIM.BAKLIYAT', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Kuru bakliyat', keywords: ['mercimek', 'nohut', 'fasulye', 'bulgur', 'pirinc', 'bakliyat'], synonyms: ['kuru fasulye', 'kirmizi mercimek'] },
  { code: 'TARIM.YEM_SAMAN', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Hayvan yemi, saman ve küspe', keywords: ['yem', 'saman', 'yonca', 'kuspe', 'kepek', 'hayvan yemi'], synonyms: ['balya saman', 'buyukbas yemi'] },
  { code: 'TARIM.TOHUM_FIDE', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Tohum, fide ve fidan', keywords: ['tohum', 'fide', 'fidan', 'bitki', 'cicek'], synonyms: ['sertifikali tohum'] },
  { code: 'TARIM.TUTUN_DIGER', categoryCode: 'TARIM', category: 'Tarım ve hayvancılık', subcategory: 'Tütün ve diğer tarım ürünleri', keywords: ['tutun', 'seker pancari', 'tarim urunu', 'ziraat'], synonyms: ['hasat urunu'] },

  // 10. Tekstil ve Hazır Giyim (8)
  { code: 'TEKSTIL.KUMAS', categoryCode: 'TEKSTIL', category: 'Tekstil ve hazır giyim', subcategory: 'Dokuma ve örme kumaş', keywords: ['kumas', 'denim', 'kot kumas', 'penye', 'orme kumas'], synonyms: ['top kumas'] },
  { code: 'TEKSTIL.IPLIK', categoryCode: 'TEKSTIL', category: 'Tekstil ve hazır giyim', subcategory: 'İplik ve bobin', keywords: ['iplik', 'pamuk iplik', 'polyester iplik', 'bobin iplik'], synonyms: ['kardelen iplik'] },
  { code: 'TEKSTIL.HAZIR_GIYIM', categoryCode: 'TEKSTIL', category: 'Tekstil ve hazır giyim', subcategory: 'Hazır giyim ve konfeksiyon', keywords: ['konfeksiyon', 'hazir giyim', 'tisort', 'pantolon', 'mont', 'giyim'], synonyms: ['askili tekstil', 'koli tekstil'] },
  { code: 'TEKSTIL.EV_TEKSTILI', categoryCode: 'TEKSTIL', category: 'Tekstil ve hazır giyim', subcategory: 'Ev tekstili ve havlu', keywords: ['havlu', 'nevresim', 'perde', 'carsaf', 'ev tekstili', 'bornoz'], synonyms: ['yatak ortusu'] },
  { code: 'TEKSTIL.HALI', categoryCode: 'TEKSTIL', category: 'Tekstil ve hazır giyim', subcategory: 'Halı ve kilim', keywords: ['hali', 'kilim', 'duvardan duvara', 'paspas'], synonyms: ['makine halisi'] },
  { code: 'TEKSTIL.DERI', categoryCode: 'TEKSTIL', category: 'Tekstil ve hazır giyim', subcategory: 'Deri, ayakkabı ve çanta', keywords: ['deri', 'ayakkabi', 'canta', 'kosele', 'saraciye'], synonyms: ['suni deri'] },
  { code: 'TEKSTIL.ELYAF', categoryCode: 'TEKSTIL', category: 'Tekstil ve hazır giyim', subcategory: 'Elyaf ve teknik tekstil', keywords: ['elyaf', 'nonwoven', 'tela', 'kece tekstil', 'teknik tekstil'], synonyms: ['polyester elyaf'] },
  { code: 'TEKSTIL.GENEL', categoryCode: 'TEKSTIL', category: 'Tekstil ve hazır giyim', subcategory: 'Tekstil ürünleri (genel)', keywords: ['tekstil', 'mensucat', 'kumas top'], synonyms: ['triko'] },

  // 11. Metal ve Maden (10)
  { code: 'METAL.CELIK_SAC', categoryCode: 'METAL', category: 'Metal ve maden', subcategory: 'Çelik sac ve rulo', keywords: ['celik sac', 'rulo sac', 'galvaniz sac', 'soguk hadde', 'sicak hadde', 'sac'], synonyms: ['dkp sac', 'levha sac'] },
  { code: 'METAL.INSAAT_DEMIRI', categoryCode: 'METAL', category: 'Metal ve maden', subcategory: 'İnşaat demiri ve kangal', keywords: ['insaat demiri', 'nervurlu demir', 'kangal demir', 'celik hasir', 'demir'], synonyms: ['filmasin'] },
  { code: 'METAL.ALUMINYUM', categoryCode: 'METAL', category: 'Metal ve maden', subcategory: 'Alüminyum profil ve levha', keywords: ['aluminyum', 'aluminyum profil', 'ekstruzyon'], synonyms: ['eloksalli profil'] },
  { code: 'METAL.BAKIR', categoryCode: 'METAL', category: 'Metal ve maden', subcategory: 'Bakır ve pirinç ürünleri', keywords: ['bakir', 'pirinc', 'bronz', 'bakir katot'], synonyms: ['bakir levha'] },
  { code: 'METAL.PASLANMAZ', categoryCode: 'METAL', category: 'Metal ve maden', subcategory: 'Paslanmaz çelik', keywords: ['paslanmaz', 'inox', '304 celik', '316 celik'], synonyms: ['krom celik'] },
  { code: 'METAL.DOKUM', categoryCode: 'METAL', category: 'Metal ve maden', subcategory: 'Döküm ve dövme metal', keywords: ['dokum', 'pik dokum', 'sfero', 'celik dokum', 'dovme'], synonyms: ['kulce metal'] },
  { code: 'METAL.BORU_PROFIL', categoryCode: 'METAL', category: 'Metal ve maden', subcategory: 'Çelik boru ve kutu profil', keywords: ['kutu profil', 'celik boru', 'npi', 'ipe', 'hea', 'celik konstrüksiyon'], synonyms: ['demir profil', 'sanayi borusu'] },
  { code: 'METAL.HURDA', categoryCode: 'METAL', category: 'Metal ve maden', subcategory: 'Hurda metal', keywords: ['hurda', 'hurda demir', 'hurda bakir', 'talas'], synonyms: ['metal hurda'] },
  { code: 'METAL.MADEN', categoryCode: 'METAL', category: 'Metal ve maden', subcategory: 'Maden cevheri ve mineral', keywords: ['maden', 'cevher', 'krom', 'bor', 'komur', 'kuvars', 'kalsit', 'feldspat'], synonyms: ['dokme maden'] },
  { code: 'METAL.GENEL', categoryCode: 'METAL', category: 'Metal ve maden', subcategory: 'Metal ürünleri (genel)', keywords: ['celik', 'metal', 'galvaniz', 'civata', 'somun'], synonyms: ['baglanti elemani'] },

  // 12. Ambalaj ve Kâğıt (8)
  { code: 'AMBALAJ.KARTON', categoryCode: 'AMBALAJ', category: 'Ambalaj ve kâğıt', subcategory: 'Karton koli ve oluklu mukavva', keywords: ['karton', 'koli', 'oluklu mukavva', 'mukavva', 'karton kutu'], synonyms: ['baskili koli'] },
  { code: 'AMBALAJ.PALET', categoryCode: 'AMBALAJ', category: 'Ambalaj ve kâğıt', subcategory: 'Ahşap palet ve sandık', keywords: ['palet', 'europalet', 'tahta sandik', 'ahsap sandik'], synonyms: ['bos palet'] },
  { code: 'AMBALAJ.STREC', categoryCode: 'AMBALAJ', category: 'Ambalaj ve kâğıt', subcategory: 'Streç film, naylon ve shrink', keywords: ['strec film', 'naylon', 'shrink', 'balonlu naylon', 'polietilen film'], synonyms: ['ambalaj filmi'] },
  { code: 'AMBALAJ.CAM_SISE', categoryCode: 'AMBALAJ', category: 'Ambalaj ve kâğıt', subcategory: 'Cam şişe ve kavanoz', keywords: ['cam sise', 'kavanoz', 'bos sise'], synonyms: ['cam ambalaj'] },
  { code: 'AMBALAJ.PLASTIK', categoryCode: 'AMBALAJ', category: 'Ambalaj ve kâğıt', subcategory: 'Plastik bidon, kasa ve şişe', keywords: ['bidon', 'plastik kasa', 'pet sise', 'ibc tank', 'poset', 'cuval', 'bigbag'], synonyms: ['plastik ambalaj', 'big bag'] },
  { code: 'AMBALAJ.METAL_KUTU', categoryCode: 'AMBALAJ', category: 'Ambalaj ve kâğıt', subcategory: 'Teneke, varil ve metal ambalaj', keywords: ['teneke kutu', 'bos varil', 'metal varil', 'kapak'], synonyms: ['metal ambalaj'] },
  { code: 'AMBALAJ.KAGIT_BOBIN', categoryCode: 'AMBALAJ', category: 'Ambalaj ve kâğıt', subcategory: 'Kâğıt bobin ve matbaa kâğıdı', keywords: ['kagit bobin', 'kraft kagit', 'kagit', 'pecete', 'tuvalet kagidi'], synonyms: ['temizlik kagidi', 'bobin kagit'] },
  { code: 'AMBALAJ.ETIKET', categoryCode: 'AMBALAJ', category: 'Ambalaj ve kâğıt', subcategory: 'Etiket, baskı ve ambalaj genel', keywords: ['etiket', 'baski', 'matbaa', 'ambalaj', 'kutu'], synonyms: ['ambalaj malzemesi'] },

  // 13. Mobilya, Sağlık ve Tüketim (6)
  { code: 'TUKETIM.MOBILYA', categoryCode: 'TUKETIM', category: 'Mobilya ve tüketim', subcategory: 'Ev ve ofis mobilyası', keywords: ['mobilya', 'koltuk', 'masa', 'sandalye', 'dolap', 'yatak', 'kanepe'], synonyms: ['ofis mobilyasi'] },
  { code: 'TUKETIM.SAGLIK', categoryCode: 'TUKETIM', category: 'Mobilya ve tüketim', subcategory: 'İlaç ve tıbbi cihaz', keywords: ['ilac', 'medikal', 'tibbi cihaz', 'serum', 'hastane malzemesi'], synonyms: ['farmasotik'], handlingHint: 'TEMP_CONTROL' },
  { code: 'TUKETIM.OYUNCAK_SPOR', categoryCode: 'TUKETIM', category: 'Mobilya ve tüketim', subcategory: 'Oyuncak, spor ve kırtasiye', keywords: ['oyuncak', 'kirtasiye', 'kitap', 'spor malzemesi', 'bisiklet'], synonyms: ['defter'] },
  { code: 'TUKETIM.ZUCACIYE', categoryCode: 'TUKETIM', category: 'Mobilya ve tüketim', subcategory: 'Züccaciye ve mutfak eşyası', keywords: ['zuccaciye', 'tencere', 'tabak', 'bardak', 'porselen'], synonyms: ['mutfak esyasi'] },
  { code: 'TUKETIM.EV_TASIMA', categoryCode: 'TUKETIM', category: 'Mobilya ve tüketim', subcategory: 'Zati eşya ve evden eve', keywords: ['zati esya', 'ev esyasi', 'tasinma', 'ofis esyasi'], synonyms: ['evden eve'] },
  { code: 'TUKETIM.KARMA', categoryCode: 'TUKETIM', category: 'Mobilya ve tüketim', subcategory: 'Karma ticari yük / parsiyel', keywords: ['karma yuk', 'parsiyel', 'grupaj', 'kargo', 'genel kargo'], synonyms: ['karma palet', 'ticari mal'] },

  // 14. Enerji ve Geri Dönüşüm (6)
  { code: 'ENERJI.AKARYAKIT', categoryCode: 'ENERJI', category: 'Enerji ve geri dönüşüm', subcategory: 'Akaryakıt ve petrol ürünleri', keywords: ['motorin', 'benzin', 'akaryakit', 'bitum', 'asfalt', 'fuel oil'], synonyms: ['petrol urunu'], handlingHint: 'ADR_REQUIRED' },
  { code: 'ENERJI.LPG_GAZ', categoryCode: 'ENERJI', category: 'Enerji ve geri dönüşüm', subcategory: 'LPG, LNG ve endüstriyel gaz', keywords: ['lpg', 'lng', 'oksijen tupu', 'azot', 'argon', 'karbondioksit'], synonyms: ['sanayi gazi'], handlingHint: 'ADR_REQUIRED' },
  { code: 'ENERJI.RUZGAR_EKIPMAN', categoryCode: 'ENERJI', category: 'Enerji ve geri dönüşüm', subcategory: 'Rüzgâr türbini ve ağır enerji', keywords: ['turbin', 'kanat', 'ruzgar', 'santral'], synonyms: ['proje yuku'], handlingHint: 'HEAVY_HAUL' },
  { code: 'ENERJI.BIYOKUTLE', categoryCode: 'ENERJI', category: 'Enerji ve geri dönüşüm', subcategory: 'Pelet, odun ve biyokütle', keywords: ['pelet', 'odun', 'biyokutle', 'pirina'], synonyms: ['yakacak'] },
  { code: 'ENERJI.GERI_DONUSUM', categoryCode: 'ENERJI', category: 'Enerji ve geri dönüşüm', subcategory: 'Plastik/kâğıt geri dönüşüm ve atık', keywords: ['geri donusum', 'atik kagit', 'atik plastik', 'hurda plastik', 'cam kirigi'], synonyms: ['atik'] },
  { code: 'ENERJI.GENEL', categoryCode: 'ENERJI', category: 'Enerji ve geri dönüşüm', subcategory: 'Enerji ekipmanı (genel)', keywords: ['enerji', 'elektrik hatti', 'direk'], synonyms: ['altyapi enerji'] },

  // Fallback
  { code: 'BILINMEYEN', categoryCode: 'BILINMEYEN', category: 'Bilinmeyen', subcategory: 'Sınıflandırılmamış yük', keywords: [], synonyms: [] },
];

export const COMMODITY_TAXONOMY: CommodityEntry[] = RAW_TAXONOMY.map((e) => ({
  ...e,
  label: e.code === 'BILINMEYEN' ? 'Bilinmeyen' : `${e.category} · ${e.subcategory}`,
}));

const BY_CODE = new Map<string, CommodityEntry>(COMMODITY_TAXONOMY.map((e) => [e.code, e]));
const BY_LABEL = new Map<string, CommodityEntry>(COMMODITY_TAXONOMY.map((e) => [e.label, e]));

// Legacy 5-category compatibility aliases
const LEGACY_MAP: Record<string, string> = {
  metal: 'METAL.GENEL',
  tekstil: 'TEKSTIL.GENEL',
  tahil: 'TARIM.MISIR',
  'yas meyve ve sebze': 'TARIM.YAS_MEYVE',
  bilinmeyen: 'BILINMEYEN',
};

export const COMMODITY_CATEGORIES = Array.from(
  new Map(COMMODITY_TAXONOMY.map((e) => [e.categoryCode, { code: e.categoryCode, name: e.category }])).values(),
);

export const VALID_COMMODITY_CODES = new Set(COMMODITY_TAXONOMY.map((e) => e.code));

export function getCommodityByCode(code: string | null | undefined): CommodityEntry | undefined {
  if (!code) return undefined;
  return BY_CODE.get(code);
}

export function getCommodityByLabel(label: string | null | undefined): CommodityEntry | undefined {
  if (!label) return undefined;
  return BY_LABEL.get(label) ?? BY_CODE.get(LEGACY_MAP[normalizeTr(label)] ?? '');
}

interface CompiledRule {
  entry: CommodityEntry;
  phrase: string;
  regex: RegExp;
  specificity: number;
}

export function foldTr(raw: string | null | undefined): string {
  return normalizeTr(raw)
    .replaceAll('ğ', 'g')
    .replaceAll('ü', 'u')
    .replaceAll('ş', 's')
    .replaceAll('ı', 'i')
    .replaceAll('ö', 'o')
    .replaceAll('ç', 'c');
}

const COMPILED_RULES: CompiledRule[] = COMMODITY_TAXONOMY.filter((e) => e.code !== 'BILINMEYEN')
  .flatMap((entry) => {
    const terms = [...entry.keywords, ...entry.synonyms];
    return terms.map((raw) => {
      const phrase = foldTr(raw);
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const isSubcategorySpecific = !entry.code.endsWith('.GENEL') ? 100 : 0;
      return {
        entry,
        phrase,
        regex: new RegExp(`(?:^| )${escaped}(?:$| )`),
        specificity: isSubcategorySpecific + phrase.length,
      };
    });
  })
  .sort((a, b) => b.specificity - a.specificity);

export function classifyCommodity(
  category: string | null | undefined,
  title: string | null | undefined,
  dictionary?: Map<string, DictionaryOverride>,
): ClassificationResult {
  const catNorm = normalizeTr(category);
  const override = dictionary?.get(catNorm);
  if (override) {
    const resolved =
      getCommodityByCode(override.productCode) ??
      getCommodityByLabel(override.product) ??
      BY_CODE.get('BILINMEYEN')!;
    return {
      code: resolved.code,
      categoryCode: resolved.categoryCode,
      category: resolved.category,
      subcategory: resolved.subcategory,
      label: resolved.label,
      source: 'DICTIONARY_EXACT',
      taxonomyVersion: TAXONOMY_VERSION,
      dictionaryRevision: override.revision,
    };
  }

  const combined = `${foldTr(category)} ${foldTr(title)}`.trim();
  if (combined) {
    for (const rule of COMPILED_RULES) {
      if (rule.regex.test(combined)) {
        return {
          code: rule.entry.code,
          categoryCode: rule.entry.categoryCode,
          category: rule.entry.category,
          subcategory: rule.entry.subcategory,
          label: rule.entry.label,
          source: 'DETERMINISTIC_RULE',
          taxonomyVersion: TAXONOMY_VERSION,
        };
      }
    }
  }

  const fallback = BY_CODE.get('BILINMEYEN')!;
  return {
    code: fallback.code,
    categoryCode: fallback.categoryCode,
    category: fallback.category,
    subcategory: fallback.subcategory,
    label: fallback.label,
    source: 'UNKNOWN',
    taxonomyVersion: TAXONOMY_VERSION,
  };
}
