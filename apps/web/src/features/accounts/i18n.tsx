'use client';

import { useEffect, useSyncExternalStore } from 'react';
import type { Locale } from '@freightos/contracts';
import { ApiError } from '@/features/private-workspace/api-client';
import { presentationCopy } from './presentation-copy';

const messages = {
  "tr": {
    "login": "Giriş yap",
    "register": "Hesap oluştur",
    "verify": "E-postayı doğrula",
    "forgot": "Parolamı unuttum",
    "reset": "Yeni parola belirle",
    "onboarding": "Şirket kurulumu",
    "invite": "Davet kabulü",
    "email": "E-posta",
    "password": "Parola",
    "confirmation": "Parolayı doğrula",
    "first": "Ad",
    "last": "Soyad",
    "show": "Parolayı göster",
    "hide": "Parolayı gizle",
    "loading": "İşleniyor…",
    "sent": "Uygunsa hesabınız için bir bağlantı gönderildi.",
    "verified": "E-posta doğrulandı. Giriş yapabilirsiniz.",
    "updated": "Değişiklik kaydedildi.",
    "resetDone": "Parola yenilendi. Tekrar giriş yapın.",
    "send": "Bağlantı gönder",
    "resend": "Yeniden gönder",
    "code": "Bağlantı kodu",
    "instructions": "E-postadaki bağlantıyı açarak işlemi tamamlayın.",
    "company": "Şirket",
    "legal": "Yasal şirket adı",
    "display": "Görünen şirket adı",
    "country": "Ülke kodu",
    "city": "Şehir",
    "currency": "Para birimi",
    "zone": "Saat dilimi",
    "language": "Dil",
    "activities": "Faaliyet türleri",
    "registration": "Ticari kayıt numarası (isteğe bağlı)",
    "carrier": "Taşıyıcı",
    "shipper": "Gönderici",
    "forwarder": "Forwarder",
    "prepare": "Çalışma alanını hazırla",
    "save": "Kaydet",
    "workspace": "Çalışma alanı",
    "demo": "Açık demo",
    "companySettings": "Şirket ayarları",
    "team": "Ekip yönetimi",
    "security": "Hesap güvenliği",
    "unverifiedBusiness": "Ticari doğrulama bekleniyor",
    "verifiedBusiness": "Ticari doğrulama tamamlandı",
    "invitations": "Davetler",
    "sendInvite": "Davet gönder",
    "cancelInvite": "Daveti iptal et",
    "members": "Üyeler",
    "role": "Rol",
    "remove": "Üyeliği kaldır",
    "confirmRemove": "Bu kullanıcının üyeliği kaldırılsın mı?",
    "owner": "Şirket sahibi",
    "admin": "Yönetici",
    "accountant": "Muhasebeci",
    "dispatcher": "Operasyon sorumlusu",
    "driver": "Sürücü",
    "viewer": "Görüntüleyici",
    "pending": "Bekliyor",
    "revoked": "İptal edildi",
    "accepted": "Kabul edildi",
    "expired": "Süresi doldu",
    "current": "Mevcut parola",
    "change": "Parolayı değiştir",
    "sessions": "Aktif oturumlar",
    "thisSession": "Bu oturum",
    "otherSession": "Diğer oturum",
    "revokeOthers": "Diğer oturumları iptal et",
    "logout": "Oturumu kapat",
    "bad": "Alanları ve bağlantı kodunu kontrol edin.",
    "unauth": "Giriş bilgileri veya oturum geçersiz.",
    "stepUp": "Güvenlik uyarıları bölümünde iki aşamalı doğrulamayı tamamlayın.",
    "forbidden": "Bu işlem için yetkinizi ve e-posta doğrulamanızı kontrol edin.",
    "missing": "Kayıt veya kullanılabilir bağlantı bulunamadı.",
    "conflict": "Kayıt değişti, bekleme süresi dolmadı veya aynı kayıt zaten mevcut.",
    "limited": "Çok fazla deneme. Daha sonra tekrar deneyin.",
    "offline": "Hizmet şu anda kullanılamıyor.",
    "again": "Tekrar dene",
    "profile": "Profil",
    "continue": "Devam et",
    "stepCompany": "Şirket bilgileri ve tercihler",
    "choose": "Organizasyon",
    "newOrg": "Yeni şirket",
    "noOrg": "Bu hesaba bağlı organizasyon bulunamadı.",
    "freight": "Özel yük kayıtları",
    "myFreight": "Yük kayıtları"
  },
  "en": {
    "login": "Sign in",
    "register": "Create account",
    "verify": "Verify email",
    "forgot": "Forgot password",
    "reset": "Set a new password",
    "onboarding": "Set up your company",
    "invite": "Accept an invitation",
    "email": "Email",
    "password": "Password",
    "confirmation": "Confirm password",
    "first": "First name",
    "last": "Last name",
    "show": "Show password",
    "hide": "Hide password",
    "loading": "Working…",
    "sent": "A link was sent if the account is eligible.",
    "verified": "Email verified. You can sign in.",
    "updated": "Changes saved.",
    "resetDone": "Password reset. Sign in again.",
    "send": "Send link",
    "resend": "Resend",
    "code": "Link code",
    "instructions": "Open the link in the email to continue.",
    "company": "Company",
    "legal": "Legal company name",
    "display": "Display name",
    "country": "Country code",
    "city": "City",
    "currency": "Currency",
    "zone": "Time zone",
    "language": "Language",
    "activities": "Business activities",
    "registration": "Registration number (optional)",
    "carrier": "Carrier",
    "shipper": "Shipper",
    "forwarder": "Freight forwarder",
    "prepare": "Set up workspace",
    "save": "Save",
    "workspace": "Workspace",
    "demo": "Open demo",
    "companySettings": "Company settings",
    "team": "Team management",
    "security": "Account security",
    "unverifiedBusiness": "Business verification pending",
    "verifiedBusiness": "Business verified",
    "invitations": "Invitations",
    "sendInvite": "Send invitation",
    "cancelInvite": "Revoke invitation",
    "members": "Members",
    "role": "Role",
    "remove": "Remove member",
    "confirmRemove": "Remove this member?",
    "owner": "Owner",
    "admin": "Administrator",
    "accountant": "Accountant",
    "dispatcher": "Dispatcher",
    "driver": "Driver",
    "viewer": "Viewer",
    "pending": "Pending",
    "revoked": "Revoked",
    "accepted": "Accepted",
    "expired": "Expired",
    "current": "Current password",
    "change": "Change password",
    "sessions": "Active sessions",
    "thisSession": "This session",
    "otherSession": "Other session",
    "revokeOthers": "Revoke other sessions",
    "logout": "Sign out",
    "bad": "Check the fields and link code.",
    "unauth": "Credentials or session are invalid.",
    "stepUp": "Complete two-step verification in Security alerts.",
    "forbidden": "Check your permission and email verification.",
    "missing": "Record or usable link not found.",
    "conflict": "The record changed, the cooldown is active, or a duplicate exists.",
    "limited": "Too many attempts. Try again later.",
    "offline": "The service is unavailable.",
    "again": "Try again",
    "profile": "Profile",
    "continue": "Continue",
    "stepCompany": "Company details and preferences",
    "choose": "Organization",
    "newOrg": "New company",
    "noOrg": "No organization is linked to this account.",
    "freight": "Private freight records",
    "myFreight": "Freight records"
  },
  "de": {
    "login": "Anmelden",
    "register": "Konto erstellen",
    "verify": "E-Mail bestätigen",
    "forgot": "Passwort vergessen",
    "reset": "Neues Passwort setzen",
    "onboarding": "Unternehmen einrichten",
    "invite": "Einladung annehmen",
    "email": "E-Mail",
    "password": "Passwort",
    "confirmation": "Passwort bestätigen",
    "first": "Vorname",
    "last": "Nachname",
    "show": "Passwort anzeigen",
    "hide": "Passwort verbergen",
    "loading": "Wird bearbeitet…",
    "sent": "Wenn das Konto berechtigt ist, wurde ein Link gesendet.",
    "verified": "E-Mail bestätigt. Sie können sich anmelden.",
    "updated": "Änderungen gespeichert.",
    "resetDone": "Passwort zurückgesetzt. Melden Sie sich erneut an.",
    "send": "Link senden",
    "resend": "Erneut senden",
    "code": "Linkcode",
    "instructions": "Öffnen Sie den Link in der E-Mail, um fortzufahren.",
    "company": "Unternehmen",
    "legal": "Gesetzlicher Firmenname",
    "display": "Anzeigename",
    "country": "Ländercode",
    "city": "Stadt",
    "currency": "Währung",
    "zone": "Zeitzone",
    "language": "Sprache",
    "activities": "Geschäftstätigkeiten",
    "registration": "Registriernummer (optional)",
    "carrier": "Frachtführer",
    "shipper": "Versender",
    "forwarder": "Spediteur",
    "prepare": "Arbeitsbereich einrichten",
    "save": "Speichern",
    "workspace": "Arbeitsbereich",
    "demo": "Offene Demo",
    "companySettings": "Unternehmenseinstellungen",
    "team": "Teamverwaltung",
    "security": "Kontosicherheit",
    "unverifiedBusiness": "Unternehmensprüfung ausstehend",
    "verifiedBusiness": "Unternehmen geprüft",
    "invitations": "Einladungen",
    "sendInvite": "Einladung senden",
    "cancelInvite": "Einladung widerrufen",
    "members": "Mitglieder",
    "role": "Rolle",
    "remove": "Mitglied entfernen",
    "confirmRemove": "Mitglied entfernen?",
    "owner": "Inhaber",
    "admin": "Administrator",
    "accountant": "Buchhalter",
    "dispatcher": "Disponent",
    "driver": "Fahrer",
    "viewer": "Betrachter",
    "pending": "Ausstehend",
    "revoked": "Widerrufen",
    "accepted": "Angenommen",
    "expired": "Abgelaufen",
    "current": "Aktuelles Passwort",
    "change": "Passwort ändern",
    "sessions": "Aktive Sitzungen",
    "thisSession": "Diese Sitzung",
    "otherSession": "Andere Sitzung",
    "revokeOthers": "Andere Sitzungen beenden",
    "logout": "Abmelden",
    "bad": "Prüfen Sie die Felder und den Linkcode.",
    "unauth": "Anmeldedaten oder Sitzung sind ungültig.",
    "stepUp": "Bestätigen Sie die Anmeldung unter Sicherheitswarnungen in zwei Schritten.",
    "forbidden": "Prüfen Sie Ihre Berechtigung und E-Mail-Bestätigung.",
    "missing": "Eintrag oder gültiger Link nicht gefunden.",
    "conflict": "Der Eintrag wurde geändert, die Wartezeit läuft oder es gibt ein Duplikat.",
    "limited": "Zu viele Versuche. Versuchen Sie es später erneut.",
    "offline": "Der Dienst ist derzeit nicht verfügbar.",
    "again": "Erneut versuchen",
    "profile": "Profil",
    "continue": "Weiter",
    "stepCompany": "Unternehmensdaten und Einstellungen",
    "choose": "Organisation",
    "newOrg": "Neues Unternehmen",
    "noOrg": "Diesem Konto ist kein Unternehmen zugeordnet.",
    "freight": "Private Frachtdatensätze",
    "myFreight": "Frachtdatensätze"
  }
} as const;
type Copy = Record<keyof typeof messages.tr | keyof typeof presentationCopy.tr, string>;
const changeEvent = 'freightos-account-language';
let volatileLocale: Locale | undefined;
function persistedLocale(): Locale | undefined {
  let cookie: Locale | undefined;
  try {
    const cookies = document.cookie.split(';').map(item => item.trim());
    const value = cookies.find(item => item.startsWith('freightos-language='))?.slice('freightos-language='.length);
    if (value === 'tr' || value === 'en' || value === 'de') {
      cookie = value;
      if (cookies.includes('freightos-language-override=' + value)) return value;
    }
  } catch { /* Storage may still be readable. */ }
  for (const key of [changeEvent, 'freightos-language']) {
    try {
      const value = localStorage.getItem(key);
      if (value === 'tr' || value === 'en' || value === 'de') return value;
    } catch { break; }
  }
  return cookie;
}
function subscribe(callback: () => void) {
  window.addEventListener(changeEvent, callback);
  function syncPreference(event: StorageEvent) {
    if (event.key !== null && event.key !== changeEvent && event.key !== 'freightos-language') return;
    volatileLocale = undefined;
    callback();
  }
  window.addEventListener('storage', syncPreference);
  return () => {
    window.removeEventListener(changeEvent, callback);
    window.removeEventListener('storage', syncPreference);
  };
}
export function setAccountLocale(locale: Locale) {
  let stored = false;
  try {
    localStorage.setItem(changeEvent, locale);
    stored = localStorage.getItem(changeEvent) === locale;
  }
  catch { /* Try the language preference cookie below. */ }
  try {
    const attributes = `Path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
    document.cookie = `freightos-language=${locale}; Max-Age=31536000; ${attributes}`;
    // A failed write can leave a stale but readable value ahead of the cookie.
    document.cookie = `freightos-language-override=${stored ? '' : locale}; Max-Age=${stored ? 0 : 31536000}; ${attributes}`;
  } catch { /* Storage remains the primary source. */ }
  // Read-only browser profiles can silently discard writes. Keep this tab usable.
  volatileLocale = persistedLocale() === locale ? undefined : locale;
  window.dispatchEvent(new Event(changeEvent));
}
export function useAccountLocale(fallback: Locale = 'tr') {
  const locale = useSyncExternalStore<Locale>(subscribe, () => volatileLocale ?? persistedLocale() ?? fallback, () => fallback);
  return { locale, t: { ...messages.tr, ...presentationCopy.tr, ...messages[locale], ...presentationCopy[locale] } satisfies Copy };
}
export function AccountLanguage({ fallback, override }: { fallback?: Locale; override?: Locale }) {
  const account = useAccountLocale(fallback);
  const locale = override ?? account.locale;
  useEffect(() => {
    const previous = document.documentElement.lang;
    document.documentElement.lang = locale;
    return () => { document.documentElement.lang = previous; };
  }, [locale]);
  return null;
}
export function LanguageSelect({ fallback }: { fallback?: Locale }) {
  const { locale, t } = useAccountLocale(fallback);
  return <label className="language-select" data-locale-code={locale.toUpperCase()}>
    <span className="language-select-label">{t.language}</span>
    <select value={locale} onChange={event => setAccountLocale(event.target.value as Locale)}>
      <option value="tr">Türkçe</option><option value="en">English</option><option value="de">Deutsch</option>
    </select>
    <span className="language-select-short" aria-hidden="true">{locale.toUpperCase()}</span>
  </label>;
}
export function errorKey(error: unknown) {
  if (!(error instanceof ApiError)) return 'offline';
  if (error.code === 'MFA_REQUIRED') return 'stepUp';
  const keys: Partial<Record<number, keyof Copy>> = {
    400: 'bad', 401: 'unauth', 403: 'forbidden', 404: 'missing', 409: 'conflict', 429: 'limited',
  };
  return keys[error.status] ?? 'offline';
}
export function localizedError(error: unknown, t: Copy) {
  return t[errorKey(error)];
}
export function accountRequestLocale() {
  return volatileLocale ?? persistedLocale();
}
export const roleKey = { OWNER: 'owner', ADMIN: 'admin', ACCOUNTANT: 'accountant', DISPATCHER: 'dispatcher', DRIVER:'driver', VIEWER: 'viewer' } as const;
export const stateKey = { PENDING: 'pending', REVOKED: 'revoked', ACCEPTED: 'accepted', EXPIRED: 'expired' } as const;
export const activityKey = { CARRIER: 'carrier', SHIPPER: 'shipper', FORWARDER: 'forwarder' } as const;
