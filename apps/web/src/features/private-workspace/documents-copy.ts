'use client';

import { ZodError } from 'zod';
import { localizedError, useAccountLocale } from '@/features/accounts/i18n';
import { ApiError } from './api-client';

const copy = {
  ART6_1A_PLACE_OF_ISSUE: ["Düzenleme yeri", "Place of issue", "Ausstellungsort"],
  ART6_1A_DATE_OF_ISSUE: ["Düzenleme tarihi", "Issue date", "Ausstellungsdatum"],
  ART6_1B_CONSIGNOR: ["Gönderici", "Consignor", "Absender"],
  ART6_1C_CARRIER: ["Taşıyıcı", "Carrier", "Frachtführer"],
  ART6_1D_PLACE_OF_TAKING_OVER: ["Yükleme yeri", "Pickup location", "Übernahmeort"],
  ART6_1D_DATE_OF_TAKING_OVER: ["Yükleme tarihi", "Pickup date", "Übernahmedatum"],
  ART6_1D_PLACE_OF_DELIVERY: ["Teslim yeri", "Delivery location", "Lieferort"],
  ART6_1E_CONSIGNEE: ["Alıcı", "Consignee", "Empfänger"],
  ART6_1F_GOODS_NATURE_AND_PACKING: ["Eşya ve ambalaj", "Goods and packing", "Gut und Verpackung"],
  ART6_1G_NUMBER_OF_PACKAGES: ["Paket sayısı", "Package count", "Packstückzahl"],
  ART6_1G_MARKS_AND_NUMBERS: ["İşaret ve numaralar", "Marks and numbers", "Zeichen und Nummern"],
  ART6_1H_GROSS_WEIGHT_KG: ["Brüt ağırlık", "Gross weight", "Bruttogewicht"],
  ART6_1I_CARRIER_CHARGES_AND_TERMS: ["Ücret ve koşullar", "Charges and terms", "Kosten und Bedingungen"],
  ART6_1J_CUSTOMS_INSTRUCTIONS: ["Gümrük talimatları", "Customs instructions", "Zollanweisungen"],
  ART6_1K_CMR_PARAMOUNT_CLAUSE: ["CMR hükmü", "CMR clause", "CMR-Klausel"],
  ART6_2_DANGEROUS_GOODS_ADR_CLASS_AND_UN: ["ADR sınıfı ve UN numarası", "ADR class and UN number", "ADR-Klasse und UN-Nummer"],
  ART6_2_COD_CURRENCY: ["Teslimde ödeme para birimi", "COD currency", "Nachnahmewährung"],
  ART6_2_DECLARED_VALUE_CURRENCY: ["Beyan edilen değer para birimi", "Declared value currency", "Währung des Warenwerts"],
  UNSIGNED: ["İmzasız", "Unsigned", "Nicht unterzeichnet"],
  SIMPLE_VISUAL_ONLY: ["Görsel imza", "Visual signature", "Visuelle Unterschrift"],
  INTERNAL_APPROVAL_ONLY: ["Kurum içi onay", "Internal approval", "Interne Freigabe"],
  OPERATIONAL_APPROVAL_ONLY: ["Operasyon onayı", "Operational approval", "Operative Freigabe"],
  RELIABLE_ELECTRONIC_AUTH_UNVERIFIED: ["Kimlik doğrulanmadı", "Authentication unverified", "Identität ungeprüft"],
  QES_VERIFIED: ["Nitelikli imza doğrulandı", "Qualified signature verified", "Qualifizierte Signatur geprüft"],
  ART3_QUALIFIED_TSP_REQUIRED: ["Nitelikli hizmet sağlayıcı gerekli", "Qualified provider required", "Qualifizierter Anbieter erforderlich"],
  // Navigation & sections
  documentsHub: ['Belgeler & CMR', 'Documents & CMR', 'Dokumente & CMR'],
  documentsHubDesc: [
    'Merkezi belge arşivi, dijital CMR/e-CMR, mobil ePOD, uyum kuralları, OCR inceleme, fatura mutabakatı ve bekleme uyuşmazlık kanıtları.',
    'Central document archive, digital CMR/e-CMR, mobile ePOD, compliance rules, OCR review, invoice reconciliation, and wait-time dispute evidence.',
    'Zentrales Dokumentenarchiv, digitales CMR/e-CMR, mobiles ePOD, Compliance-Regeln, OCR-Prüfung, Rechnungsabgleich und Wartezeit-Streitbeweise.',
  ],
  tabArchive: ['Belge Arşivi & OCR', 'Document Archive & OCR', 'Dokumentenarchiv & OCR'],
  tabCmr: ['Dijital CMR / e-CMR', 'Digital CMR / e-CMR', 'Digitales CMR / e-CMR'],
  tabEpod: ['Mobil ePOD & Fotoğraf', 'Mobile ePOD & Photos', 'Mobiles ePOD & Fotos'],
  tabCompliance: ['Eksik & Süre Uyum Kuralları', 'Missing & Expiry Rules', 'Fehlende & Ablaufregeln'],
  tabReconciliation: ['Fatura & CPIE Mutabakatı', 'Invoice & CPIE Reconciliation', 'Rechnungs- & CPIE-Abgleich'],
  tabDisputes: ['Bekleme Uyuşmazlık Kanıtı', 'Wait-Time Dispute Dossier', 'Wartezeit-Streitakte'],
  tabRetention: ['KVKK Saklama & Anonimleştirme', 'GDPR Retention & Anonymization', 'DSGVO-Aufbewahrung & Anonymisierung'],

  // Document Categories
  CMR: ['CMR Taşıma Senedi', 'CMR Consignment Note', 'CMR-Frachtbrief'],
  ECMR: ['e-CMR Belgesi', 'e-CMR Document', 'e-CMR-Dokument'],
  POD: ['Teslimat Kanıtı (POD)', 'Proof of Delivery (POD)', 'Abliefernachweis (POD)'],
  EPOD: ['Elektronik Teslimat Kanıtı (ePOD)', 'Electronic POD (ePOD)', 'Elektronischer Abliefernachweis (ePOD)'],
  WAYBILL: ['İrsaliye', 'Waybill / Delivery Note', 'Lieferschein'],
  INVOICE: ['Fatura', 'Invoice', 'Rechnung'],
  TRANSPORT_CONTRACT: ['Taşıma Sözleşmesi', 'Transport Contract', 'Beförderungsvertrag'],
  LOADING_PHOTO: ['Yükleme Fotoğrafı', 'Loading Photo', 'Verladefoto'],
  UNLOADING_PHOTO: ['Boşaltma Fotoğrafı', 'Unloading Photo', 'Entladefoto'],
  VEHICLE_REGISTRATION: ['Araç Ruhsatı', 'Vehicle Registration', 'Fahrzeugschein'],
  TRAILER_REGISTRATION: ['Treyler Ruhsatı', 'Trailer Registration', 'Anhängerzulassung'],
  INSURANCE_CERTIFICATE: ['Sigorta Poliçesi / Sertifikası', 'Insurance Certificate', 'Versicherungsnachweis'],
  INSPECTION_CERTIFICATE: ['Muayene Sertifikası', 'Inspection Certificate', 'Prüfbescheinigung'],
  DRIVER_LICENSE: ['Sürücü Ehliyeti', 'Driver Licence', 'Führerschein'],
  ADR_CERTIFICATE: ['ADR Sertifikası', 'ADR Certificate', 'ADR-Bescheinigung'],
  COMPETENCE_CERTIFICATE: ['Mesleki Yeterlilik (SRC)', 'Competence Certificate', 'Berufskraftfahrerqualifikation'],
  TRANSPORT_PERMIT: ['Taşıma Yetki Belgesi', 'Transport Permit', 'Beförderungsgenehmigung'],
  CUSTOMS_TRANSIT: ['Gümrük / Transit Belgesi', 'Customs / Transit Document', 'Zoll- / Versanddokument'],
  FUEL_RECEIPT: ['Yakıt Fişi / Faturası', 'Fuel Receipt', 'Tankbeleg'],
  TOLL_RECEIPT: ['Geçiş Ücreti Belgesi', 'Toll Receipt', 'Mautbeleg'],
  OTHER: ['Diğer Belge', 'Other Document', 'Sonstiges Dokument'],

  // Lifecycle & Verification Statuses
  PENDING_UPLOAD: ['Yükleme Bekliyor', 'Pending Upload', 'Upload ausstehend'],
  ACTIVE: ['Aktif', 'Active', 'Aktiv'],
  SUPERSEDED: ['Eski Sürüm', 'Superseded', 'Ersetzt'],
  ARCHIVED: ['Arşivlendi', 'Archived', 'Archiviert'],
  CANCELLED: ['İptal Edildi', 'Cancelled', 'Storniert'],
  ANONYMIZED: ['Anonimleştirildi (KVKK)', 'Anonymized (GDPR)', 'Anonymisiert (DSGVO)'],

  UNVERIFIED: ['Doğrulanmamış', 'Unverified', 'Ungeprüft'],
  PENDING_REVIEW: ['İnceleme Bekliyor', 'Pending Review', 'Prüfung ausstehend'],
  VERIFIED: ['Doğrulandı', 'Verified', 'Geprüft'],
  REJECTED: ['Reddedildi', 'Rejected', 'Abgelehnt'],
  EXPIRED: ['Süresi Dolmuş', 'Expired', 'Abgelaufen'],
  VERIFICATION_UNAVAILABLE: ['Doğrulama Kullanılamıyor', 'Verification Unavailable', 'Prüfung nicht verfügbar'],

  NONE: ['Doğrulama Kaynağı Yok', 'No Verification Source', 'Keine Prüfquelle'],
  MANUAL_INTERNAL_REVIEW: ['Dahili Manuel İnceleme', 'Manual Internal Review', 'Interne manuelle Prüfung'],
  OFFICIAL_AUTHORITY_VERIFIED: ['Resmi Kurum Doğrulamalı', 'Official Authority Verified', 'Behördlich bestätigt'],

  // Malware scan & quarantine
  QUARANTINED: ['Karantinada', 'Quarantined', 'Unter Quarantäne'],
  SCAN_UNAVAILABLE: ['Tarayıcı Kullanılamıyor', 'Scanner Unavailable', 'Scanner nicht verfügbar'],
  QUARANTINE_RELEASED_UNSCANNED: ['Karantina Kaldırıldı (Taranmadı)', 'Quarantine Released (Unscanned)', 'Quarantäne aufgehoben (ungeprüft)'],
  CLEAN: ['Temiz', 'Clean', 'Sauber'],
  INFECTED: ['Virüslü / Engellendi', 'Infected / Blocked', 'Infiziert / Gesperrt'],

  // Entity kinds & requirement scopes
  ORGANIZATION: ['Şirket', 'Company', 'Unternehmen'],
  COMPANY: ['Şirket', 'Company', 'Unternehmen'],
  ROUTE_COUNTRY: ['Rota Ülkesi', 'Route Country', 'Routenland'],
  VEHICLE: ['Araç', 'Vehicle', 'Fahrzeug'],
  TRAILER: ['Treyler', 'Trailer', 'Auflieger'],
  DRIVER: ['Sürücü', 'Driver', 'Fahrer'],
  FREIGHT: ['Yük', 'Freight', 'Fracht'],
  BOOKING: ['Rezervasyon', 'Booking', 'Buchung'],
  TRIP: ['Sefer', 'Trip', 'Fahrt'],
  TRIP_STOP: ['Sefer Durağı', 'Trip Stop', 'Fahrtstopp'],
  FINANCE_ENTRY: ['Finans Kaydı', 'Finance Entry', 'Finanzbuchung'],
  WAIT_DISPUTE: ['Bekleme Uyuşmazlığı', 'Wait Dispute', 'Wartezeitstreit'],

  // Archive & Upload UI
  uploadDocument: ['Yeni Belge Yükle', 'Upload New Document', 'Neues Dokument hochladen'],
  uploadNewVersion: ['Yeni Sürüm Yükle', 'Upload New Version', 'Neue Version hochladen'],
  documentTitle: ['Belge Başlığı', 'Document Title', 'Dokumenttitel'],
  category: ['Kategori', 'Category', 'Kategorie'],
  documentNumber: ['Belge Numarası', 'Document Number', 'Dokumentnummer'],
  issuingAuthority: ['Düzenleyen Kurum', 'Issuing Authority', 'Ausstellende Behörde'],
  issueDate: ['Düzenleme Tarihi', 'Issue Date', 'Ausstellungsdatum'],
  validFrom: ['Geçerlilik Başlangıcı', 'Valid From', 'Gültig ab'],
  validUntil: ['Geçerlilik Bitişi', 'Valid Until', 'Gültig bis'],
  containsPersonalData: ['Kişisel veri içerir (KVKK / GDPR)', 'Contains personal data (GDPR / KVKK)', 'Enthält personenbezogene Daten (DSGVO)'],
  selectFile: ['Dosya Seç (PDF, PNG, JPEG, WEBP, TXT · maks. 10 MB)', 'Choose File (PDF, PNG, JPEG, WEBP, TXT · max 10 MB)', 'Datei wählen (PDF, PNG, JPEG, WEBP, TXT · max. 10 MB)'],
  linkEntity: ['İlişkili Kayıt (isteğe bağlı)', 'Link to Entity (optional)', 'Mit Datensatz verknüpfen (optional)'],
  entityId: ['Kayıt ID (UUID)', 'Entity ID (UUID)', 'Datensatz-ID (UUID)'],
  stopSequence: ['Durak Sırası', 'Stop Sequence', 'Stopp-Reihenfolge'],
  uploadStepInfo: [
    '2 adımlı güvenli yükleme: önce üst veri oluşturulur, ardından gerçek dosya baytları ve sihirli bayt (magic-byte) imzası doğrulanır. Tarayıcı yapılandırılmadıkça dosya karantinada kalır.',
    '2-step secure upload: metadata is created first, then file bytes and magic-byte signatures are verified. Files remain quarantined until scanned or explicitly released by OWNER/ADMIN.',
    'Sicherer 2-Schritt-Upload: Zuerst Metadaten anlegen, dann Datei-Bytes und Magic-Byte-Signatur prüfen. Dateien bleiben unter Quarantäne, bis sie geprüft oder von OWNER/ADMIN freigegeben werden.',
  ],
  fileTooLarge: ['Dosya 10 MB sınırını aşıyor.', 'File exceeds the 10 MB limit.', 'Datei überschreitet das 10-MB-Limit.'],
  invalidFileType: ['Desteklenmeyen dosya türü veya dosya içeriği MIME türüyle uyuşmuyor.', 'Unsupported file type or content does not match MIME type.', 'Nicht unterstützter Dateityp oder Inhalt stimmt nicht mit MIME-Typ überein.'],
  missingFile: ['Lütfen bir dosya seçin.', 'Please select a file.', 'Bitte wählen Sie eine Datei aus.'],
  downloadTokenBtn: ['Güvenli İndirme Linki Oluştur & İndir', 'Generate Secure Token & Download', 'Sicheren Token erstellen & herunterladen'],
  quarantineBlockedNote: [
    'Bu sürüm karantinada. İndirme ve paylaşım için OWNER/ADMIN tarafından risk onayı ile karantinadan çıkarılmalıdır.',
    'This version is quarantined. An OWNER/ADMIN must explicitly acknowledge unscanned risk to release it before download or sharing.',
    'Diese Version ist unter Quarantäne. OWNER/ADMIN muss das Risiko bestätigen und freigeben, bevor Download oder Teilen möglich ist.',
  ],
  releaseQuarantine: ['Karantinayı Kaldır (OWNER/ADMIN)', 'Release Quarantine (OWNER/ADMIN)', 'Quarantäne aufheben (OWNER/ADMIN)'],
  acknowledgeRisk: [
    'Dosyanın otomatik zararlı yazılım taramasından geçmediğini kabul ediyorum',
    'I acknowledge this file has not passed automated malware scanning',
    'Ich bestätige, dass diese Datei keinen automatischen Virenscan durchlaufen hat',
  ],
  reason: ['Gerekçe', 'Reason', 'Begründung'],
  verifyDocument: ['Doğrulama Durumunu Güncelle', 'Update Verification Status', 'Prüfstatus aktualisieren'],
  verificationLevelNote: [
    'Resmi kurum doğrulaması yalnızca harici/resmi teyit varsa seçilmelidir; aksi halde Dahili Manuel İnceleme kullanın.',
    'Select Official Authority Verified only when confirmed against an official source; otherwise use Manual Internal Review.',
    'Behördlich bestätigt nur bei offizieller Bestätigung wählen; sonst Interne manuelle Prüfung verwenden.',
  ],
  verificationNote: ['Doğrulama Notu', 'Verification Note', 'Prüfnotiz'],
  shareDocument: ['Şirketler Arası Paylaşım', 'Cross-Company Share', 'Unternehmensübergreifend teilen'],
  targetOrgId: ['Hedef Organizasyon ID', 'Target Organization ID', 'Ziel-Organisations-ID'],
  bookingId: ['Rezervasyon ID (isteğe bağlı)', 'Booking ID (optional)', 'Buchungs-ID (optional)'],
  allowDownload: ['İndirmeye izin ver', 'Allow download', 'Download erlauben'],
  revokeShare: ['Paylaşımı İptal Et', 'Revoke Share', 'Freigabe widerrufen'],
  revokedAt: ['İptal edildi', 'Revoked', 'Widerrufen'],
  anonymizeBtn: ['Kişisel Verileri Anonimleştir (KVKK)', 'Anonymize Personal Data (GDPR)', 'Personenbezogene Daten anonymisieren (DSGVO)'],
  versions: ['Sürümler (Değiştirilemez)', 'Immutable Versions', 'Unveränderliche Versionen'],
  contentHash: ['SHA-256 Özet', 'SHA-256 Hash', 'SHA-256-Hash'],
  sizeBytes: ['Boyut', 'Size', 'Größe'],

  // OCR / Extraction
  ocrTitle: ['OCR & Metin Çıkarma İncelemesi', 'OCR & Text Extraction Review', 'OCR- & Textextraktionsprüfung'],
  runExtraction: ['Metin / OCR Çıkarımını Başlat', 'Run Text / OCR Extraction', 'Text- / OCR-Extraktion starten'],
  runDemoFixture: ['Örnek Fatura Çıkarımı Çalıştır (Demo)', 'Run Sample Invoice Extraction (Demo)', 'Beispiel-Rechnungsextraktion (Demo)'],
  ocrEngineBlocked: [
    'Yerel OCR motoru (Tesseract) bu sunucuda kurulu değil (BLOCKED_ENGINE_UNAVAILABLE). Metin tabanlı PDF dosyaları yerel PDF ayrıştırıcıyla okunur; taranmış görseller için harici OCR gerekir.',
    'Local OCR engine (Tesseract) is unavailable on this host (BLOCKED_ENGINE_UNAVAILABLE). Text-based PDFs are parsed natively; scanned images require an OCR engine.',
    'Lokale OCR-Engine (Tesseract) ist auf diesem Host nicht verfügbar (BLOCKED_ENGINE_UNAVAILABLE). Text-PDFs werden nativ gelesen; gescannte Bilder erfordern OCR.',
  ],
  ocrConfidenceUnavailable: ['Motor güven skoru yok (sahte yüzde üretilmez)', 'No engine confidence (never fabricated)', 'Keine Engine-Konfidenz (nie erfunden)'],
  ocrHumanGate: [
    'Çıkarılan alanlar insan onayı olmadan asla fatura veya finans kaydı oluşturmaz.',
    'Extracted fields never create invoices or finance entries without explicit human approval.',
    'Extrahierte Felder erzeugen niemals Rechnungen oder Finanzbuchungen ohne ausdrückliche Freigabe.',
  ],
  approveExtractionBtn: ['Seçili Alanları Onayla / Düzelt', 'Approve / Correct Fields', 'Felder freigeben / korrigieren'],
  createInvoiceFromOcr: ['Onaylı Çıktıdan Fatura Oluştur', 'Create Invoice from Approved Extraction', 'Rechnung aus freigegebener Extraktion erstellen'],
  EXTRACTED: ['Çıkarıldı', 'Extracted', 'Extrahiert'],
  NEEDS_REVIEW: ['İnceleme Gerekli', 'Needs Review', 'Prüfung erforderlich'],
  APPROVED: ['Onaylandı', 'Approved', 'Freigegeben'],
  CORRECTED: ['Düzeltildi', 'Corrected', 'Korrigiert'],
  BLOCKED_ENGINE_UNAVAILABLE: ['Motor Kullanılamıyor (BLOCKED)', 'Engine Unavailable (BLOCKED)', 'Engine nicht verfügbar (BLOCKED)'],
  FAILED: ['Başarısız', 'Failed', 'Fehlgeschlagen'],

  // Compliance / Missing & Expiring Rules
  evaluateCompliance: ['Uyum Durumunu Değerlendir', 'Evaluate Compliance', 'Compliance prüfen'],
  todayUtc: ['Bugün (UTC)', 'Today (UTC)', 'Heute (UTC)'],
  plannedTransportDate: ['Planlanan Taşıma Tarihi', 'Planned Transport Date', 'Geplantes Transportdatum'],
  routeCountries: ['Rota Ülkeleri (ör. TR,BG,DE)', 'Route Countries (e.g. TR,BG,DE)', 'Routenländer (z. B. TR,BG,DE)'],
  adrRequired: ['ADR Tehlikeli Madde Gerekli', 'ADR Dangerous Goods Required', 'ADR-Gefahrgut erforderlich'],
  isInternational: ['Uluslararası Taşıma', 'International Carriage', 'Internationaler Transport'],
  daysToday: ['Bugüne göre gün', 'Days from today', 'Tage ab heute'],
  daysAtTransport: ['Taşıma tarihine göre gün', 'Days at transport date', 'Tage am Transportdatum'],
  legalSource: ['Yasal Kaynak', 'Legal Source', 'Rechtsquelle'],
  effectiveFrom: ['Yürürlük Tarihi', 'Effective From', 'Gültig ab'],
  MISSING: ['Eksik', 'Missing', 'Fehlt'],
  UPLOADED: ['Yüklendi (Doğrulanmadı)', 'Uploaded (Unverified)', 'Hochgeladen (Ungeprüft)'],
  EXPIRING_SOON: ['Süresi Yaklaşıyor', 'Expiring Soon', 'Läuft bald ab'],
  NOT_APPLICABLE: ['Uygulanmaz', 'Not Applicable', 'Nicht anwendbar'],
  COMPLIANT_VERIFIED: ['Tam Uyumlu (Doğrulanmış)', 'Compliant & Verified', 'Konform & Geprüft'],
  ACTION_REQUIRED: ['Aksiyon Gerekli (Eksik / Süre)', 'Action Required (Missing / Expiring)', 'Handlungsbedarf (Fehlend / Ablaufend)'],
  BLOCKED_EXPIRED_OR_REJECTED: ['Engellendi (Süresi Dolmuş / Reddedilmiş)', 'Blocked (Expired / Rejected)', 'Blockiert (Abgelaufen / Abgelehnt)'],
  addRule: ['Özel Kural Ekle', 'Add Custom Rule', 'Eigene Regel hinzufügen'],

  // CMR / e-CMR
  createCmrFromTrip: ['Seferden Otomatik CMR Oluştur', 'Auto-Create CMR from Trip', 'CMR automatisch aus Fahrt erstellen'],
  createCmrManual: ['Yeni CMR Oluştur', 'Create CMR', 'CMR erstellen'],
  cmrNumber: ['CMR Numarası', 'CMR Number', 'CMR-Nummer'],
  cmrLifecycle: ['CMR Yaşam Döngüsü', 'CMR Lifecycle', 'CMR-Lebenszyklus'],
  ecmrLegalStatus: ['UNECE e-CMR Hukuki Durum', 'UNECE e-CMR Legal Status', 'UNECE e-CMR Rechtsstatus'],
  signatureReliability: ['İmza Güvenilirliği (Madde 3)', 'Signature Reliability (Art. 3)', 'Signaturzuverlässigkeit (Art. 3)'],
  art5Agreed: ['Madde 5 Elektronik Usul Anlaşması Onaylı', 'Art. 5 Electronic Procedure Agreed', 'Art. 5 Elektronisches Verfahren vereinbart'],
  art6Particulars: ['UNECE Madde 6(1) / 6(2) Alanları', 'UNECE Art. 6(1) / 6(2) Particulars', 'UNECE Art. 6(1) / 6(2) Angaben'],
  consignor: ['Gönderici (Madde 6.1.b)', 'Consignor (Art. 6.1.b)', 'Absender (Art. 6.1.b)'],
  carrier: ['Taşıyıcı (Madde 6.1.c)', 'Carrier (Art. 6.1.c)', 'Frachtführer (Art. 6.1.c)'],
  consignee: ['Alıcı (Madde 6.1.e)', 'Consignee (Art. 6.1.e)', 'Empfänger (Art. 6.1.e)'],
  issueCmr: ['CMR Yayınla (ISSUE)', 'Issue CMR', 'CMR ausstellen'],
  signCmr: ['CMR İmzala / Onayla', 'Sign / Approve CMR', 'CMR signieren / genehmigen'],
  amendCmr: ['Yeni Revizyon Oluştur (AMEND)', 'Amend (New Revision)', 'Ändern (Neue Revision)'],
  cancelCmr: ['CMR İptal Et', 'Cancel CMR', 'CMR stornieren'],
  downloadCmrPdf: ['Unicode PDF İndir', 'Download Unicode PDF', 'Unicode-PDF herunterladen'],
  amendNotice: [
    'Düzenleme yeni bir revizyon oluşturur; önceki revizyondaki imzalar yeni revizyona kesinlikle aktarılmaz.',
    'Amending creates a new revision; signatures from earlier revisions are NEVER carried forward.',
    'Eine Änderung erstellt eine neue Revision; frühere Signaturen werden NIEMALS übertragen.',
  ],
  tspBlockedNotice: [
    'Nitelikli e-İmza Sağlayıcı (TSP): BLOCKED_EXTERNAL_PROVIDER — Basit çizim veya kullanıcı onayı operasyonel dijital CMR içindir, tek başına hukuken geçerli e-CMR değildir.',
    'Qualified e-Signature TSP: BLOCKED_EXTERNAL_PROVIDER — Simple drawn or user approval produces an operational digital CMR, NOT legally valid UNECE e-CMR.',
    'Qualifizierter e-Signatur-TSP: BLOCKED_EXTERNAL_PROVIDER — Einfache Zeichnung/Freigabe erzeugt ein operatives digitales CMR, kein rechtsgültiges UNECE e-CMR.',
  ],
  DRAFT: ['Taslak', 'Draft', 'Entwurf'],
  ISSUED: ['Yayınlandı', 'Issued', 'Ausgestellt'],
  PARTIALLY_SIGNED: ['Kısmi İmzalı', 'Partially Signed', 'Teilweise signiert'],
  SIGNED: ['İmzalandı', 'Signed', 'Signiert'],
  AMENDED: ['Revize Edildi', 'Amended', 'Geändert'],

  // Legal validity statuses
  DRAFT_NOT_VALID: ['Taslak — Hukuken Geçersiz', 'Draft — Not Valid', 'Entwurf — Nicht gültig'],
  DIGITAL_CMR_OPERATIONAL_ONLY: ['Dijital CMR (Yalnızca Operasyonel)', 'Digital CMR (Operational Only)', 'Digitales CMR (Nur operativ)'],
  NOT_LEGALLY_VALID_ECMR_UNVERIFIED_COUNTRY: ['e-CMR Geçersiz: Ülke Taraf Değil', 'Not Valid e-CMR: Non-Party Country', 'Kein gültiges e-CMR: Land kein Vertragsstaat'],
  NOT_LEGALLY_VALID_ECMR_DOMESTIC: ['e-CMR Geçersiz: Yurtiçi Taşıma', 'Not Valid e-CMR: Domestic Carriage', 'Kein gültiges e-CMR: Inlandsbeförderung'],
  NOT_LEGALLY_VALID_ECMR_MISSING_ART5_AGREEMENT: ['e-CMR Geçersiz: Madde 5 Anlaşması Eksik', 'Not Valid e-CMR: Missing Art. 5 Agreement', 'Kein gültiges e-CMR: Fehlende Art.-5-Vereinbarung'],
  NOT_LEGALLY_VALID_ECMR_UNQUALIFIED_SIGNATURE: ['Operasyonel Dijital CMR (Nitelikli e-İmza Yok)', 'Operational Digital CMR (No Qualified TSP)', 'Operatives digitales CMR (Keine qualifizierte e-Signatur)'],
  LEGALLY_VALID_ECMR: ['Hukuken Geçerli UNECE e-CMR', 'Legally Valid UNECE e-CMR', 'Rechtsgültiges UNECE e-CMR'],

  // Signature methods & roles
  SIMPLE_DRAWN: ['Basit Çizim İmza', 'Simple Drawn Signature', 'Einfache gezeichnete Signatur'],
  USER_APPROVAL: ['Kullanıcı Onayı', 'User Approval', 'Benutzerfreigabe'],
  QUALIFIED_ESIGNATURE: ['Nitelikli e-İmza (sağlayıcı gerekli)', 'Qualified e-signature (provider required)', 'Qualifizierte e-Signatur (Anbieter erforderlich)'],
  CONSIGNOR: ['Gönderici', 'Consignor', 'Absender'],
  CARRIER: ['Taşıyıcı', 'Carrier', 'Frachtführer'],
  CONSIGNEE: ['Alıcı', 'Consignee', 'Empfänger'],
  CUSTOMS_AGENT: ['Gümrük Müşaviri', 'Customs Agent', 'Zollagent'],
  clearSignature: ['İmzayı Temizle', 'Clear Signature', 'Signatur löschen'],
  signerName: ['İmzalayan Adı', 'Signer Name', 'Name des Unterzeichners'],
  signerAuthority: ['Ünvan / Yetki', 'Authority / Role', 'Funktion / Vollmacht'],
  consentStatement: ['Açık Rıza / Onay Beyanı', 'Explicit Consent Statement', 'Ausdrückliche Einwilligungserklärung'],

  // ePOD
  epodStateMachineNote: [
    'ePOD kaydı teslimat kanıtını saklar; sefer durum makinesini (Trip.status) otomatik olarak atlamaz veya COMPLETED yapmaz.',
    'ePOD records delivery proof and NEVER automatically bypasses or completes the Trip status state machine.',
    'ePOD speichert den Abliefernachweis und umgeht oder beendet NIEMALS automatisch die Fahrt-Statusmaschine.',
  ],
  recordEpod: ['ePOD Teslimat Kanıtı Kaydet', 'Record ePOD', 'ePOD erfassen'],
  stopSeqLabel: ['Durak Sırası', 'Stop Sequence', 'Stopp-Nummer'],
  deliveryStatusLabel: ['Teslimat Durumu', 'Delivery Status', 'Zustellstatus'],
  podVerificationLabel: ['POD Doğrulama Durumu', 'POD Verification Status', 'POD-Prüfstatus'],
  DELIVERED_CLEAN: ['Hasarsız Teslim', 'Delivered Clean', 'Einwandfrei zugestellt'],
  DELIVERED_WITH_RESERVATIONS: ['Şerhli Teslimat', 'Delivered with Reservations', 'Zugestellt mit Vorbehalt'],
  PARTIAL_DELIVERY: ['Kısmi Teslimat', 'Partial Delivery', 'Teillieferung'],
  REFUSED: ['Teslimat Reddedildi', 'Delivery Refused', 'Annahme verweigert'],
  DISPUTED: ['Uyuşmazlıklı', 'Disputed', 'Strittig'],
  recipientName: ['Teslim Alan Adı', 'Recipient Name', 'Empfängername'],
  recipientRole: ['Teslim Alan Görevi', 'Recipient Role', 'Rolle des Empfängers'],
  expectedQty: ['Beklenen Miktar', 'Expected Qty', 'Erwartete Menge'],
  deliveredQty: ['Teslim Edilen', 'Delivered Qty', 'Zugestellte Menge'],
  damagedQty: ['Hasarlı', 'Damaged Qty', 'Beschädigt'],
  missingQty: ['Eksik', 'Missing Qty', 'Fehlmenge'],
  unitLabel: ['Birim', 'Unit', 'Einheit'],
  reservations: ['Şerhler / Hasar Notu', 'Reservations / Damage Notes', 'Vorbehalte / Schadensnotiz'],
  remarks: ['Operasyonel Açıklama', 'Operational Remarks', 'Betriebliche Bemerkungen'],
  geoConsentLabel: [
    'Konum paylaşımına açık rıza veriyorum (yalnızca tarayıcı koordinat sağlarsa kaydedilir, asla uydurulmaz)',
    'I consent to sharing browser geolocation (recorded only if device supplies coordinates, never fabricated)',
    'Ich stimme der Standortfreigabe zu (nur erfasst, wenn Browser Koordinaten liefert, nie erfunden)',
  ],
  captureLocation: ['Konumu Al', 'Capture Location', 'Standort erfassen'],
  attachPhoto: ['Teslimat Fotoğrafı Ekle (PNG/JPEG/WEBP)', 'Attach Delivery Photo (PNG/JPEG/WEBP)', 'Lieferfoto anhängen (PNG/JPEG/WEBP)'],

  // Invoice Reconciliation & Wait Disputes
  reconcileInvoice: ['Fatura Oluştur & Seferlere Dağıt', 'Create & Reconcile Invoice', 'Rechnung anlegen & zuordnen'],
  direction: ['Yön', 'Direction', 'Richtung'],
  PAYABLE: ['Ödenecek (Gider)', 'Payable (Cost)', 'Verbindlichkeit (Kosten)'],
  RECEIVABLE: ['Tahsil Edilecek (Gelir)', 'Receivable (Revenue)', 'Forderung (Einnahme)'],
  issuerName: ['Düzenleyen Firma', 'Issuer Name', 'Aussteller'],
  invoiceNumber: ['Fatura No', 'Invoice Number', 'Rechnungsnummer'],
  invoiceDate: ['Fatura Tarihi', 'Invoice Date', 'Rechnungsdatum'],
  dueDate: ['Vade Tarihi', 'Due Date', 'Fälligkeitsdatum'],
  taxBasis: ['Vergi Matrahı', 'Tax Basis', 'Steuerbasis'],
  netAmount: ['Net Tutar', 'Net Amount', 'Nettobetrag'],
  taxAmount: ['KDV / Vergi', 'Tax Amount', 'Steuerbetrag'],
  grossAmount: ['Brüt Toplam', 'Gross Total', 'Bruttobetrag'],
  allocations: ['Sefer Bazlı Dağıtımlar', 'Trip Allocations', 'Fahrtzuordnungen'],
  addAllocation: ['Dağıtım Satırı Ekle', 'Add Allocation Row', 'Zuordnungszeile hinzufügen'],
  postToLedger: ['Deftere İşle (Yalnızca COMPLETED sefer)', 'Post to Ledger (COMPLETED trip only)', 'Ins Hauptbuch buchen (nur COMPLETED-Fahrt)'],
  recordPayment: ['Ödeme Kaydet', 'Record Payment', 'Zahlung erfassen'],
  paymentAmount: ['Ödeme Tutarı', 'Payment Amount', 'Zahlungsbetrag'],
  paymentProofDoc: ['Ödeme Dekontu Belgesi', 'Payment Proof Document', 'Zahlungsbeleg-Dokument'],
  voidInvoice: ['Faturayı İptal Et (VOID)', 'Void Invoice', 'Rechnung stornieren (VOID)'],
  estimatedVsActual: ['Tahmini CPIE vs Gerçekleşen Fatura', 'Estimated CPIE vs Actual Invoiced', 'Geschätztes CPIE vs. Tatsächlich abgerechnet'],
  doubleCountGuard: ['Çifte Sayım Koruması Doğrulandı', 'Double-Count Guard Passed', 'Doppelzählungsschutz bestanden'],

  UNPAID: ['Ödenmedi', 'Unpaid', 'Unbezahlt'],
  PARTIALLY_PAID: ['Kısmi Ödendi', 'Partially Paid', 'Teilweise bezahlt'],
  PAID: ['Ödendi', 'Paid', 'Bezahlt'],
  OVERDUE: ['Vadesi Geçmiş', 'Overdue', 'Überfällig'],
  VOIDED: ['İptal (Void)', 'Voided', 'Storniert'],

  waitDisputeDisclaimer: [
    'HUKUKİ UYARI (EVIDENCE_DOSSIER_NOT_BINDING_LEGAL_DECISION): Bu dosya yalnızca kanıt ve zaman çizelgesi sunar; bağlayıcı hukuki karar, emanet (escrow) veya otomatik tahsilat niteliği taşımaz.',
    'LEGAL DISCLAIMER (EVIDENCE_DOSSIER_NOT_BINDING_LEGAL_DECISION): This dossier provides operational evidence and timelines only; it is NOT a binding legal decision, escrow, or automated settlement.',
    'RECHTSHINWEIS (EVIDENCE_DOSSIER_NOT_BINDING_LEGAL_DECISION): Diese Akte dient nur der Beweis- und Zeitachsendokumentation und ist KEINE verbindliche Rechtsentscheidung.',
  ],
  createWaitDispute: ['Bekleme Uyuşmazlık Dosyası Aç', 'Open Wait-Time Dispute Case', 'Wartezeit-Streitakte anlegen'],
  contractFreeWaitMinutes: ['Sözleşme Ücretsiz Bekleme (dk)', 'Contract Free Wait (min)', 'Vertragliche Frei-Wartezeit (Min.)'],
  totalRecordedWaitMinutes: ['Toplam Kayıtlı Bekleme (dk)', 'Total Recorded Wait (min)', 'Erfasste Wartezeit gesamt (Min.)'],
  billableWaitMinutes: ['Faturalanabilir Bekleme (dk)', 'Billable Wait (min)', 'Abrechenbare Wartezeit (Min.)'],
  claimedAmount: ['Talep Edilen Tutar', 'Claimed Amount', 'Geforderter Betrag'],
  rateAmount: ['Birim Ücret', 'Rate Amount', 'Tarifsatz'],
  rateUnit: ['Ücret Birimi', 'Rate Unit', 'Tarifeinheit'],
  HOURLY: ['Saatlik', 'Hourly', 'Stündlich'],
  DAILY: ['Günlük', 'Daily', 'Täglich'],
  addWaitEvent: ['Zaman Çizelgesine Olay Ekle', 'Add Timeline Event', 'Ereignis zur Zeitachse hinzufügen'],
  postWaitFee: ['Onaylı Bekleme Ücretini Deftere İşle', 'Post Agreed Fee to Ledger', 'Vereinbarte Gebühr verbuchen'],
  countsAsLegalRest: ['Yasal dinlenme sayılır (faturalanmaz)', 'Counts as legal rest (excluded from billing)', 'Gilt als gesetzliche Ruhezeit (nicht abrechenbar)'],

  // Tracking
  trackingLinks: ['Müşteri Takip Bağlantıları', 'Customer Tracking Links', 'Kunden-Tracking-Links'],
  createTrackingLink: ['Takip Bağlantısı Oluştur', 'Create Tracking Link', 'Tracking-Link erstellen'],
  revokeTrackingLink: ['Bağlantıyı İptal Et', 'Revoke Link', 'Link widerrufen'],
  trackingPublicTitle: ['Sefer Durum Takibi (Kısıtlı Görünüm)', 'Shipment Status Tracking (Redacted View)', 'Sendungsverfolgung (Geschwärzte Ansicht)'],
  trackingInvalid: [
    'Bu takip bağlantısı geçersiz, süresi dolmuş veya iptal edilmiş.',
    'This tracking link is invalid, expired, or has been revoked.',
    'Dieser Tracking-Link ist ungültig, abgelaufen oder wurde widerrufen.',
  ],
  trackingRedactionNotice: [
    'Gizlilik koruması: Sürücü kimliği, ehliyet/ADR belgeleri ve özel taşıyıcı finans/fatura tutarları varsayılan olarak gizlenmiştir.',
    'Privacy protection: Driver identity, driver licence/ADR documents, and private carrier financial/invoice amounts are redacted by default.',
    'Datenschutz: Fahreridentität, Führerschein-/ADR-Dokumente und private Frachtführer-Finanzdaten sind standardmäßig geschwärzt.',
  ],

  // Common actions & errors
  viewerRestrictedNotice: [
    'Görüntüleyici (VIEWER) rolü kısıtlı mali belgeleri, faturaları ve ticari tutarları görüntüleyemez veya değiştiremez.',
    'Viewer role cannot access restricted financial documents, invoices, or commercial amounts.',
    'Die Rolle Betrachter (VIEWER) hat keinen Zugriff auf vertrauliche Finanzdokumente, Rechnungen oder Beträge.',
  ],
  QUARANTINE_BLOCKED: [
    'Dosya karantinada olduğu için indirilemiyor veya paylaşılamıyor.',
    'File cannot be downloaded or shared while quarantined.',
    'Datei kann während der Quarantäne nicht heruntergeladen oder geteilt werden.',
  ],
  TRIP_INCOMPLETE: [
    'Sefer henüz COMPLETED durumuna geçmediği için finans defterine işlenemez.',
    'Trip must be COMPLETED before posting allocations to the finance ledger.',
    'Die Fahrt muss COMPLETED sein, bevor Buchungen ins Finanzbuch übernommen werden.',
  ],
  OVERLAPPING_WAIT_INTERVAL: [
    'Bu bekleme aralığı aynı dosyadaki mevcut bir aralıkla çakışıyor.',
    'This waiting interval overlaps an existing interval on the same dispute.',
    'Dieses Wartezeitintervall überschneidet sich mit einem vorhandenen Intervall.',
  ],
  DOCUMENT_VERSION_CONFLICT: [
    'Belge başka bir işlemde güncellendi. Lütfen yenileyip tekrar deneyin.',
    'Document changed concurrently. Please refresh and retry.',
    'Dokument wurde gleichzeitig geändert. Bitte aktualisieren und erneut versuchen.',
  ],
  DOCUMENT_IMMUTABLE: [
    'İptal edilmiş veya anonimleştirilmiş belge değiştirilemez.',
    'Cancelled or anonymized documents cannot be modified.',
    'Stornierte oder anonymisierte Dokumente können nicht geändert werden.',
  ],
  DOCUMENT_NOT_UPLOADED: [
    'Dosyası henüz yüklenmemiş belge üzerinde bu işlem yapılamaz.',
    'This action requires an uploaded document file.',
    'Diese Aktion erfordert eine hochgeladene Dokumentdatei.',
  ],
  FILE_TOO_LARGE: [
    'Dosya 10 MB sınırını aşıyor.',
    'File exceeds the 10 MB limit.',
    'Datei überschreitet das 10-MB-Limit.',
  ],
  DUPLICATE_INVOICE: [
    'Aynı fatura numarası veya belge özetiyle aktif bir fatura zaten kayıtlı.',
    'An active invoice with the same invoice number or file hash already exists.',
    'Eine aktive Rechnung mit derselben Rechnungsnummer oder Datei-Hash existiert bereits.',
  ],
  INVOICE_NET_PLUS_TAX_MUST_EQUAL_GROSS: [
    'Fatura net + vergi tutarı brüt toplama eşit olmalıdır.',
    'Invoice net + tax must equal gross amount.',
    'Rechnungs-Netto + Steuer muss dem Bruttobetrag entsprechen.',
  ],
  ALLOCATIONS_EXCEED_INVOICE_GROSS: [
    'Sefer dağıtımları fatura brüt toplamını aşamaz.',
    'Trip allocations cannot exceed invoice gross total.',
    'Fahrtzuordnungen dürfen den Rechnungs-Bruttobetrag nicht überschreiten.',
  ],
  PAYMENT_EXCEEDS_INVOICE_GROSS: [
    'Ödenen toplam tutar fatura brüt tutarını aşamaz.',
    'Total paid amount cannot exceed invoice gross total.',
    'Der gezahlte Gesamtbetrag darf den Rechnungs-Bruttobetrag nicht überschreiten.',
  ],
  WAIT_FEE_ALREADY_POSTED: [
    'Bu uyuşmazlık için bekleme ücreti daha önce deftere işlendi.',
    'Wait fee has already been posted to the ledger for this dispute.',
    'Die Wartegebühr wurde für diesen Streitfall bereits gebucht.',
  ],
  DUPLICATE_WAIT_FEE: [
    'Bu bekleme talebi için mükerrer finans kaydı engellendi.',
    'Duplicate wait fee ledger entry blocked.',
    'Doppelte Wartegebühren-Buchung blockiert.',
  ],
  EPOD_PARTIAL_DELIVERY_REQUIRES_QUANTITY_SHORTFALL: [
    'Kısmi teslimat için eksik miktar veya beklenen/teslim edilen farkı girilmelidir.',
    'Partial delivery requires a missing quantity or delivered shortfall.',
    'Teillieferung erfordert eine Fehlmenge oder Lieferabweichung.',
  ],
  EPOD_RESERVATIONS_REQUIRED_FOR_RESERVATION_STATUS: [
    'Şerhli teslimat için şerh açıklaması veya hasarlı miktar girilmelidir.',
    'Delivery with reservations requires reservation notes or damaged quantity.',
    'Zustellung mit Vorbehalt erfordert Vorbehaltshinweise oder Schadensmenge.',
  ],
  EPOD_REFUSAL_REASON_REQUIRED: [
    'Teslimat reddi için şerh veya açıklama alanına gerekçe girilmelidir.',
    'Refused delivery requires a reason in reservations or remarks.',
    'Annahmeverweigerung erfordert eine Begründung.',
  ],
  EPOD_REFUSED_MUST_NOT_HAVE_POSITIVE_DELIVERED_QTY: [
    'Reddedilen teslimatta teslim edilen miktar sıfır olmalıdır.',
    'Refused delivery must not have positive delivered quantity.',
    'Bei Annahmeverweigerung muss die zugestellte Menge null sein.',
  ],

  // Trip statuses
  PLANNED: ['Planlandı', 'Planned', 'Geplant'],
  LOADING: ['Yükleniyor', 'Loading', 'Wird beladen'],
  IN_TRANSIT: ['Taşımada', 'In Transit', 'Unterwegs'],
  DELIVERED: ['Teslim Edildi', 'Delivered', 'Zugestellt'],
  COMPLETED: ['Tamamlandı', 'Completed', 'Abgeschlossen'],

  // Extraction & Wait Dispute Statuses / Events / Categories
  PENDING: ['Bekliyor', 'Pending', 'Ausstehend'],
  EVIDENCE_COLLECTED: ['Kanıt Toplandı', 'Evidence Collected', 'Beweise gesammelt'],
  SUBMITTED: ['Gönderildi', 'Submitted', 'Eingereicht'],
  UNDER_REVIEW: ['İnceleniyor', 'Under Review', 'In Prüfung'],
  OBJECTED: ['İtiraz Edildi', 'Objected', 'Einspruch erhoben'],
  RESOLVED_AGREED: ['Uzlaşıldı', 'Resolved (Agreed)', 'Einvernehmlich gelöst'],
  CLOSED_UNRESOLVED: ['Uzlaşmasız Kapatıldı', 'Closed Unresolved', 'Ungelöst geschlossen'],

  ARRIVED: ['Varış', 'Arrived', 'Angekommen'],
  LOADING_START: ['Yükleme Başladı', 'Loading Start', 'Beladebeginn'],
  LOADING_END: ['Yükleme Bitti', 'Loading End', 'Beladeende'],
  UNLOADING_START: ['Boşaltma Başladı', 'Unloading Start', 'Entladebeginn'],
  UNLOADING_END: ['Boşaltma Bitti', 'Unloading End', 'Entladeende'],
  DELAY_LOGGED: ['Gecikme Kaydedildi', 'Delay Logged', 'Verzögerung erfasst'],
  PARTY_APPROVED: ['Taraf Onayladı', 'Party Approved', 'Partei genehmigt'],
  OBJECTION_RAISED: ['İtiraz Bildirildi', 'Objection Raised', 'Einspruch erhoben'],
  EVIDENCE_ATTACHED: ['Kanıt Eklendi', 'Evidence Attached', 'Beweis angehängt'],
  STATUS_CHANGED: ['Durum Değişti', 'Status Changed', 'Status geändert'],

  BORDER_CROSSING: ['Sınır Geçişi', 'Border Crossing', 'Grenzübergang'],
  CUSTOMS: ['Gümrük', 'Customs', 'Zoll'],
  UNLOADING: ['Boşaltma', 'Unloading', 'Entladung'],
  PORT: ['Liman', 'Port', 'Hafen'],
  FERRY: ['Feribot', 'Ferry', 'Fähre'],
  TERMINAL: ['Terminal', 'Terminal', 'Terminal'],
  OPERATIONAL_WAIT: ['Operasyonel Bekleme', 'Operational Wait', 'Betriebliche Wartezeit'],

  FUEL: ['Yakıt', 'Fuel', 'Kraftstoff'],
  TOLL: ['Geçiş Ücreti', 'Toll', 'Maut'],
  BORDER: ['Sınır Masrafı', 'Border Fee', 'Grenzgebühr'],
  MAINTENANCE: ['Bakım', 'Maintenance', 'Wartung'],
  INSURANCE: ['Sigorta', 'Insurance', 'Versicherung'],
  OFFICE: ['Ofis / Genel', 'Office / Overhead', 'Büro / Gemeinkosten'],
  EXTRA_REVENUE: ['Ek Gelir', 'Extra Revenue', 'Zusatzerlös'],

  DRIVER_IDENTITY: ['Sürücü Kimliği', 'Driver Identity', 'Fahreridentität'],
  ADR_PERSONAL_DOCUMENTS: ['ADR Kişisel Belgeleri', 'ADR Personal Documents', 'Persönliche ADR-Dokumente'],
  FREIGHT_PRICE: ['Navlun Tutarı', 'Freight Price', 'Frachtpreis'],
  INVOICES: ['Faturalar', 'Invoices', 'Rechnungen'],
  CARRIER_COSTS: ['Taşıyıcı Maliyetleri', 'Carrier Costs', 'Frachtführerkosten'],
} as const;

export type DocsCopyKey = keyof typeof copy;
const langIdx = { tr: 0, en: 1, de: 2 } as const;

export function useDocumentsCopy() {
  const { t, locale } = useAccountLocale();
  const idx = langIdx[locale];
  const d = (key: DocsCopyKey): string => copy[key][idx];
  const tr = (trText: string, enText: string, deText: string) =>
    locale === 'tr' ? trText : locale === 'de' ? deText : enText;
  const labelOrKey = (value: string): string =>
    Object.hasOwn(copy, value) ? copy[value as DocsCopyKey][idx] : value;

  return {
    t,
    locale,
    d,
    tr,
    labelOrKey,
    errorText: (error: unknown) => {
      if (error instanceof ZodError) {
        const first = error.issues[0];
        const path = first?.path.length ? ` (${first.path.join('.')})` : '';
        return `${t.bad}${path}`;
      }
      if (error instanceof ApiError) {
        if (error.code && Object.hasOwn(copy, error.code)) {
          return copy[error.code as DocsCopyKey][idx];
        }
        return localizedError(error, t);
      }
      if (error instanceof Error) {
        if (Object.hasOwn(copy, error.message)) {
          return copy[error.message as DocsCopyKey][idx];
        }
        if (error.message) {
          return error.message;
        }
      }
      return localizedError(error, t);
    },
  };
}
