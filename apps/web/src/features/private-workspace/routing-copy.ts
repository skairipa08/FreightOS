import { useAccountLocale } from '@/features/accounts/i18n';

export function useRoutingCopy() {
  const { locale, t } = useAccountLocale();
  const tr = (trText: string, enText: string, deText: string) =>
    locale === 'tr' ? trText : locale === 'de' ? deText : enText;

  const enumText = (code: string): string => {
    const map: Record<string, [string, string, string]> = {
      // Objectives
      FASTEST: ['En hızlı', 'Fastest', 'Schnellste'],
      SHORTEST: ['En kısa', 'Shortest', 'Kürzeste'],
      LOWEST_ECONOMIC_COST: ['En düşük ekonomik maliyet', 'Lowest economic cost', 'Niedrigste Gesamtkosten'],
      AVOID_TOLLS: ['Ücretli yollardan kaçın', 'Avoid tolls', 'Maut vermeiden'],
      AVOID_FERRY: ['Feribottan kaçın', 'Avoid ferry', 'Fähren vermeiden'],
      AVOID_COUNTRIES: ['Ülke kaçınma', 'Avoid countries', 'Länder vermeiden'],
      CUSTOM_WAYPOINTS: ['Ara duraklı', 'Custom waypoints', 'Mit Zwischenstopps'],

      // Data sources
      LIVE_PROVIDER: ['Canlı sağlayıcı', 'Live provider', 'Live-Anbieter'],
      FIXTURE_SYNTHETIC: ['Sentetik / Fixture verisi', 'Synthetic / Fixture data', 'Synthetische / Fixture-Daten'],
      USER_PROVIDED: ['Kullanıcı karayolu verisi', 'User road distance', 'Benutzer-Straßendistanz'],
      UNAVAILABLE: ['Kullanılamıyor', 'Unavailable', 'Nicht verfügbar'],

      // Providers
      HERE: ['HERE Truck Routing', 'HERE Truck Routing', 'HERE Truck Routing'],
      PTV_LOGISTICS: ['PTV Logistics Truck', 'PTV Logistics Truck', 'PTV Logistics Truck'],
      CUSTOM: ['Özel Kurumsal Ağ Geçidi', 'Custom Routing Gateway', 'Eigenes Routing-Gateway'],
      FIXTURE: ['Test / Demo Fixture Sağlayıcısı', 'Test / Demo Fixture Provider', 'Test- / Demo-Fixture-Anbieter'],

      // Toll coverage
      VERIFIED_PRICED: ['Doğrulanmış ücretli', 'Verified priced', 'Verifiziert bepreist'],
      VERIFIED_FREE_ROAD: ['Doğrulanmış ücretsiz yol', 'Verified toll-free road', 'Verifiziert mautfrei'],
      PARTIAL: ['Kısmi kapsam', 'Partial coverage', 'Teilweise Abdeckung'],

      // Toll charge types
      DISTANCE_TOLL: ['Mesafe bazlı otoyol', 'Distance-based toll', 'Streckenmaut'],
      VIGNETTE: ['Vinyet', 'Vignette', 'Vignette'],
      BRIDGE: ['Köprü', 'Bridge', 'Brücke'],
      TUNNEL: ['Tünel', 'Tunnel', 'Tunnel'],
      SPECIAL_ROAD: ['Özel geçiş yolu', 'Special road', 'Sondermautstrecke'],
      FERRY: ['Feribot', 'Ferry', 'Fähre'],
      RAIL: ['Tren / Ro-La', 'Rail / Ro-La', 'Bahn / Ro-La'],
      URBAN_LEZ: ['Düşük emisyon bölgesi', 'Low emission zone', 'Umweltzone'],

      // Vignette ownership
      EXISTING_VALID: ['Mevcut geçerli vinyet (0 ek nakit)', 'Existing valid vignette (0 extra cash)', 'Vorhandene Vignette (0 Zusatzkosten)'],
      NEW_PURCHASE_REQUIRED: ['Yeni vinyet alımı gerekli', 'New vignette purchase required', 'Neukauf erforderlich'],
      NOT_APPLICABLE: ['Uygulanmaz', 'Not applicable', 'Nicht zutreffend'],

      // Restriction statuses
      CHECKED_CLEAR: ['Uygun (kontrol edildi)', 'Clear (checked)', 'Freigegeben (geprüft)'],
      VIOLATION: ['Kısıt ihlali', 'Restriction violation', 'Beschränkungsverstoß'],
      WARNING: ['Uyarı', 'Warning', 'Warnung'],
      NOT_CHECKED_MISSING_PROFILE: ['Eksik araç verisi', 'Missing vehicle profile', 'Fehlende Fahrzeugdaten'],
      NOT_CHECKED_PROVIDER_UNSUPPORTED: ['Sağlayıcı desteklemiyor', 'Provider unsupported', 'Anbieter unterstützt nicht'],

      // Restriction dimensions
      HEIGHT: ['Yükseklik', 'Height', 'Höhe'],
      WIDTH: ['Genişlik', 'Width', 'Breite'],
      LENGTH: ['Uzunluk', 'Length', 'Länge'],
      WEIGHT: ['Toplam ağırlık', 'Total weight', 'Gesamtgewicht'],
      AXLE_LOAD: ['Aks yükü', 'Axle load', 'Achslast'],
      TRUCK_BAN: ['Kamyon yasağı', 'Truck ban', 'Lkw-Fahrverbot'],
      ADR_TUNNEL: ['ADR / Tünel', 'ADR / Tunnel', 'ADR / Tunnel'],
      LOW_EMISSION_ZONE: ['Emisyon bölgesi', 'Low emission zone', 'Umweltzone'],
      TIME_BAN: ['Zaman kısıtı', 'Time-dependent ban', 'Zeitliches Fahrverbot'],
      TEMPORARY_CLOSURE: ['Geçici kapanma', 'Temporary closure', 'Temporäre Sperrung'],
      SEASONAL: ['Mevsimsel kısıt', 'Seasonal restriction', 'Saisonale Beschränkung'],

      // Leg kinds
      EMPTY_APPROACH: ['Boş yaklaşma', 'Empty approach', 'Leeranfahrt'],
      LOADED_HAUL: ['Yüklü taşıma', 'Loaded haul', 'Lastfahrt'],
      WAYPOINT_SEGMENT: ['Ara durak etabı', 'Waypoint segment', 'Zwischenstopp-Etappe'],
      RETURN_EMPTY_APPROACH: ['Dönüşe boş yaklaşma', 'Return empty approach', 'Leeranfahrt zur Rückladung'],
      RETURN_LOADED_HAUL: ['Yüklü dönüş', 'Loaded return haul', 'Rückladung'],
      RETURN_POST_EMPTY: ['Hedefe boş dönüş', 'Post-return empty leg', 'Leerfahrt zum Ziel'],
      BASELINE_EMPTY_RETURN: ['Referans boş dönüş', 'Baseline empty return', 'Referenz-Leerfahrt'],

      // Coverage matrix support
      LIVE_VERIFIED: ['Canlı doğrulandı', 'Live verified', 'Live verifiziert'],
      PROVIDER_DOCUMENTED: ['Sağlayıcı belgeli (canlı beklenir)', 'Provider documented (unverified live)', 'Anbieter-dokumentiert (nicht live geprüft)'],
      TRANSITION_REGIME: ['Geçiş rejimi (tarih/tonaj)', 'Transition regime (date/weight)', 'Übergangsregime (Datum/Gewicht)'],
      PARTIAL_COVERAGE: ['Kısmi kapsam', 'Partial coverage', 'Teilweise Abdeckung'],
      VIGNETTE_ONLY: ['Vinyet ağırlıklı', 'Vignette based', 'Vignettenpflicht'],
      UNVERIFIED_EXTERNAL: ['Dış doğrulama gerekli', 'External verification needed', 'Externe Prüfung erforderlich'],
      UNSUPPORTED: ['Desteklenmiyor', 'Unsupported', 'Nicht unterstützt'],

      // Route confidence
      VERIFIED_TRUCK_ROUTE: ['Doğrulanmış kamyon rotası', 'Verified truck route', 'Verifizierte Lkw-Route'],
      APPROXIMATE_CITY_LEVEL_ROUTE: ['Yaklaşık (şehir düzeyi)', 'Approximate (city-level)', 'Ungefähr (Stadtebene)'],
      USER_ROAD_DISTANCE: ['Kullanıcı karayolu mesafesi', 'User road distance', 'Benutzer-Straßendistanz'],

      // Warnings
      CITY_LEVEL_APPROXIMATE_ENDPOINT_NOT_DOOR_TO_DOOR: [
        'Şehir seviyesi yaklaşık nokta; kapıdan kapıya doğrulanmış rota değildir.',
        'City-level approximate endpoint; not a door-to-door verified route.',
        'Ungefährer Punkt auf Stadtebene; keine Tür-zu-Tür verifizierte Route.',
      ],
      VEHICLE_RESTRICTIONS_INCOMPLETE: [
        'Araç ölçü/ağırlık alanlarından bazıları eksik olduğu için tam yasal uygunluk onaylanamadı.',
        'Some vehicle profile fields are missing; full restriction compliance could not be verified.',
        'Einige Fahrzeugdaten fehlen; vollständige Beschränkungsprüfung nicht bestätigt.',
      ],
      TOLL_COVERAGE_PARTIAL: [
        'Bazı ülkeler/kesimler için geçiş ücreti verisi kısmi; eksik ücret sıfır sayılmaz.',
        'Toll coverage is partial for some countries/segments; missing tolls are not treated as zero.',
        'Mautabdeckung für einige Länder teilweise; fehlende Maut gilt nicht als null.',
      ],
      TOLL_DATA_UNAVAILABLE: [
        'Geçiş ücreti verisi bulunamadı; bilinmeyen ücret sıfır sayılmaz.',
        'Toll data unavailable; unknown tolls are not treated as zero.',
        'Mautdaten nicht verfügbar; unbekannte Maut wird nicht als null gewertet.',
      ],
      NON_EU_RS_TOLL_UNVERIFIED_PARTIAL: [
        'AB dışı Sırbistan transit geçiş ücreti dış doğrulama gerektirir.',
        'Non-EU Serbia transit toll requires external tariff verification.',
        'Serbien-Transitmaut (Nicht-EU) erfordert externe Tarifprüfung.',
      ],
      NON_EU_CUSTOMS_BORDER_CH: [
        'İsviçre (AB dışı) gümrük sınır geçişi ve LSVA tarifesi uygulanır.',
        'Switzerland (non-EU) customs border crossing and LSVA tariff apply.',
        'Schweiz (Nicht-EU) Zollgrenze und LSVA-Tarif gelten.',
      ],
      FERRY_SCHEDULE_DEPENDENT: [
        'Feribot sefer saatlerine ve rezervasyon müsaitliğine bağlıdır.',
        'Subject to ferry schedule and vessel booking availability.',
        'Abhängig von Fährfahrplan und Buchungsverfügbarkeit.',
      ],
      SAME_CITY_DIFFERENT_ADDRESS_NON_ZERO_KM: [
        'Aynı şehirdeki farklı adresler için gerçek karayolu mesafesi hesaplandı (sıfır km varsayılmadı).',
        'Real road distance calculated between different addresses in the same city (not zero km).',
        'Reale Straßendistanz zwischen verschiedenen Adressen derselben Stadt berechnet.',
      ],
      PROVIDER_UNCONFIGURED_USING_USER_ROAD_DISTANCE: [
        'Dış rota sağlayıcısı yapılandırılmadı; yalnızca kullanıcı tarafından girilen karayolu mesafesi kullanıldı.',
        'No external routing provider configured; user-provided road distance used without geometry.',
        'Kein Routing-Anbieter konfiguriert; benutzerdefinierte Straßendistanz ohne Geometrie verwendet.',
      ],
      COMPLIANT_VERIFIED: ['Hukuken uygun (Doğrulandı)', 'Compliant (Verified)', 'Rechtskonform (Verifiziert)'],
      NON_COMPLIANT_WINDOW: ['Teslimat penceresini aşar', 'Misses delivery window', 'Verpasst Zeitfenster'],
      UNVERIFIED_MISSING_DRIVER_HISTORY: ['Doğrulanamadı (Sürücü geçmişi eksik)', 'Unverified (Missing history)', 'Ungeprüft (Historie fehlt)'],
      UNVERIFIED_NOT_CALCULATED: ['Sürücü süresi hesaplanmadı', 'Driver hours not calculated', 'Lenkzeiten nicht berechnet'],
      MEETS_WINDOW: ['Teslimat penceresine uygun', 'Meets delivery window', 'Zeitfenster eingehalten'],
      MISSES_WINDOW: ['Teslimat penceresini aşar', 'Misses delivery window', 'Zeitfenster überschritten'],
      UNVERIFIED_MISSING_HISTORY: ['Doğrulanamadı (Geçmiş eksik)', 'Unverified (Missing history)', 'Ungeprüft (Historie fehlt)'],
      NO_WINDOW_SPECIFIED: ['Teslimat penceresi belirtilmedi', 'No window specified', 'Kein Zeitfenster angegeben'],
      HORIZON_EXCEEDED: ['Tahmin ufku aşıldı', 'Forecast horizon exceeded', 'Vorhersagehorizont überschritten'],
      LIVE_AND_HISTORICAL: ['Canlı + tarihsel trafik', 'Live + historical traffic', 'Live + historischer Verkehr'],
      HISTORICAL_ONLY: ['Tarihsel trafik profili', 'Historical traffic profile', 'Historisches Verkehrsprofil'],
      LIVE_IGNORED_FUTURE_DEPARTURE: ['Gelecek kalkış (canlı trafik hariç)', 'Future departure (live skipped)', 'Zukünftige Abfahrt (Live ignoriert)'],
      DRIVER_TACHOGRAPH_HISTORY_UNKNOWN_CANNOT_CONFIRM_LEGAL_COMPLIANCE: [
        'Sürücü takograf geçmişi bilinmiyor; mola planı yalnızca senaryo tahminidir ve hukuki uygunluk sayılmaz.',
        'Driver tachograph history is unknown; break plan is scenario-only and cannot confirm legal compliance.',
        'Tachographenhistorie unbekannt; Plan dient nur als Szenario ohne Rechtsbestätigung.',
      ],
      WEATHER_FORECAST_HORIZON_EXCEEDED: [
        'Rota meteorolojik tahmin ufkunu aşıyor; eksik kesimlere sahte hava tahmini üretilmedi.',
        'Route exceeds meteorological forecast horizon; unavailable weather segments are not fabricated.',
        'Route überschreitet Vorhersagehorizont; fehlendes Wetter wird nicht simuliert.',
      ],
      RECALCULATION_LOOP_MAX_ITERATIONS_UNCONVERGED: [
        'Maksimum yeniden hesaplama turuna ulaşıldı; ETA belirsizliği korunuyor.',
        'Maximum recalculation iterations reached; ETA uncertainty noted.',
        'Maximale Neuberechnungszyklen erreicht; ETA-Unsicherheit bleibt.',
      ],
    };
    const hit = map[code];
    if (hit) return tr(hit[0], hit[1], hit[2]);
    return code.replaceAll('_', ' ').toLowerCase();
  };

  return { locale, t, tr, enumText };
}
