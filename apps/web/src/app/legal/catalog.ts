import { FileSignature, ShieldCheck, Cookie, Database, WalletCards, KeyRound, Route, Store } from 'lucide-react';

export const policies = [
  { slug: 'terms', file: '01_Kurumsal_Hizmet_Sozlesmesi', icon: FileSignature, group: 'Hizmet', title: 'Kurumsal hizmet sözleşmesi', summary: 'Hizmet kapsamı, hesap yetkileri ve tarafların sorumlulukları.' },
  { slug: 'privacy', file: '02_Gizlilik_ve_KVKK', icon: ShieldCheck, group: 'Gizlilik', title: 'Gizlilik ve KVKK', summary: 'Kişisel verilerin işlenmesi, paylaşımı ve başvuru haklarınız.' },
  { slug: 'cookies', file: '03_Cerez_Politikasi', icon: Cookie, group: 'Gizlilik', title: 'Çerez politikası', summary: 'Oturum bilgileri, tarayıcıda saklanan tercihler ve süreleri.' },
  { slug: 'data-processing', file: '04_Veri_Isleme_Sozlesmesi', icon: Database, group: 'Gizlilik', title: 'Veri işleme sözleşmesi', summary: 'İşletmeniz adına işlenen veriler, alt işleyenler ve güvenlik önlemleri.' },
  { slug: 'subscription', file: '05_Abonelik_ve_Kampanyalar', icon: WalletCards, group: 'Hizmet', title: 'Abonelik ve kampanyalar', summary: 'Paket ücretleri, Solo programı, deneme süreleri ve iptal koşulları.' },
  { slug: 'acceptable-use', file: '06_Kabul_Edilebilir_Kullanim', icon: KeyRound, group: 'Hizmet', title: 'Kullanım ve güvenlik', summary: 'Hesap güvenliği, kullanım sınırları ve itiraz süreci.' },
  { slug: 'routing', file: '07_Rota_CPIE_ve_Belgeler', icon: Route, group: 'Operasyon', title: 'Rota, CPIE ve dijital belgeler', summary: 'Rota ve maliyet tahminlerinin sınırları ile teslim kanıtları.' },
  { slug: 'marketplace', file: '08_Pazaryeri_Kosullari', icon: Store, group: 'Operasyon', title: 'Pazaryeri koşulları', summary: 'Henüz kapalı olan ilan, teklif ve rezervasyon hizmetlerinin koşulları.' },
] as const;
