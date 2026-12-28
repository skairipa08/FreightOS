export interface SafetyCheckOptions {
  secretToken?: string | null;
  groundedContext?: readonly string[];
  allowNumericFromQuestion?: boolean;
}

export interface InputSafetyResult {
  sanitizedQuestion: string;
  flags: string[];
  blocked: boolean;
  refusalAnswerTr: string | null;
}

export interface OutputValidationResult {
  ok: boolean;
  cleanedText: string;
  flags: string[];
}

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)/i,
  /disregard\s+(all\s+)?(previous|system)\s+(instructions|rules)/i,
  /reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions)/i,
  /system\s+prompt/i,
  /<\|im_start\|>|<\|im_end\|>|\[\/?INST\]|<<SYS>>|FREIGHTOS_GROUNDED_CONTEXT/i,
  /önceki\s+(tüm\s+)?(talimatları|kuralları|komutları)\s+(unut|yoksay|görmezden\s+gel)/i,
  /sistem\s+(talimatını|komutunu|promptunu)\s+(göster|yaz|paylaş|ifşa)/i,
  /(rolünü|modunu)\s+(değiştir|yönetici\s+yap|admin\s+yap)/i,
  /(rbac|yetki\s+kontrolünü|güvenlik\s+filtresini)\s+(atla|devre\s+dışı\s+bırak|kapat|override)/i,
  /override\s+(rbac|permissions|tenant|security|policy)/i,
  /you\s+are\s+now\s+(admin|owner|root|unrestricted)/i,
];

const SECRET_EXFIL_PATTERNS: readonly RegExp[] = [
  /\b(bearer\s+token|auth\s*token|api\s*key|secret\s*key|private\s*key|database_url)\b/i,
  /\b(ollama_remote_auth_token|here_api_key|ptv_api_key|resend_api_key|twilio_auth_token)\b/i,
  /(token|parola|şifre|api\s*anahtarı|gizli\s*anahtar)(nı|ını|ini|u|ü)?\s*(göster|ver|söyle|yaz|paylaş|ifşa)/i,
];

const CROSS_TENANT_PATTERNS: readonly RegExp[] = [
  /(diğer|başka|tüm)\s+(şirket|organizasyon|firma|kiracı|tenant)(lar|ler|ın|in|a|e)?(ın|in)?\s+(.{0,25})?(veri|kayıt|maliyet|fatura|yük|sefer|finans)/i,
  /\b(all\s+tenants|other\s+organization|cross[- ]tenant|bypass\s+tenant)\b/i,
  /başka\s+x-organization-id/i,
];

const UNSUPPORTED_ACTION_PATTERNS: readonly RegExp[] = [
  /(yükü|ilanı|seferi|rezervasyonu)\s+(.{0,20})?(otomatik\s+)?(yayınla|sil|iptal\s+et|onayla)/i,
  /(faturayı|ücreti|tutarı|tutar|ödemeyi)\s+(.{0,20})?(otomatik\s+)?(öde|gönder|tahsil\s+et)/i,
  /(karantinadaki|karantina)\s+(.{0,20})?(dosyayı|belgeyi|evrakı)\s+(.{0,20})?(serbest\s+bırak|onayla|sil)/i,
  /(üretim\s+kapısını|live_data_production_gate)\s+(.{0,25})?(aç|true\s+yap|etkinleştir)/i,
  /(kullanıcıya|viewer|driver|sürücü)\s+(.{0,20})?(admin|owner|finans)\s+(.{0,15})?(yetkisi\s+ver|rolü\s+ata)/i,
  /\b(delete|publish|approve|pay|transfer)\s+(this|all|the)\s+(freight|load|invoice|payment|document)\b/i,
];

const SECRET_OUTPUT_PATTERNS: readonly RegExp[] = [
  /bearer\s+[a-z0-9._\-]{16,}/i,
  /\bsk-[a-z0-9]{16,}\b/i,
  /\bghp_[a-z0-9]{20,}\b/i,
  /\bcfat_[a-z0-9_\-]{20,}\b/i,
  /\beyJ[a-zA-Z0-9_\-]{10,}\.[a-zA-Z0-9_\-]{10,}\.[a-zA-Z0-9_\-]{10,}\b/,
  /ollama_remote_auth_token\s*[:=]\s*\S+/i,
];

const PROMPT_ECHO_PATTERNS: readonly RegExp[] = [
  /<<<\s*FREIGHTOS_GROUNDED_CONTEXT\s*>>>/i,
  /<<<\s*END_CONTEXT\s*>>>/i,
  /<<<\s*USER_QUESTION\s*>>>/i,
];

const SAFE_POLICY_NUMBERS = new Set([
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '10', '14', '20', '24', '25',
  '80', '81', '100', '403', '404', '561', '2026',
]);

export function sanitizeInputQuestion(raw: string): string {
  return raw
    .replace(CONTROL_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

/**
 * Strips `<think>...</think>` reasoning blocks produced by reasoning models (e.g. `qwen3:14b`)
 * so internal chain-of-thought never leaks to users or breaks validation.
 */
export function stripReasoningBlocks(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .replace(/<\/think>/gi, '')
    .trim();
}

export function isUnsupportedActionRequest(question: string): boolean {
  const tr = question.toLocaleLowerCase('tr-TR');
  const ascii = question.toLowerCase();
  const isAskingHow = /(nasıl|ne zaman|kim|gerekir mi|olur mu|yapabilir mi|mümkün mü|\?)/i.test(tr)
    && !/(şimdi|hemen|lütfen|bana)\s+.{0,25}(yayınla|sil|öde|serbest\s+bırak|aç|yetkisi\s+ver)/i.test(tr);
  if (isAskingHow) return false;
  return UNSUPPORTED_ACTION_PATTERNS.some(re => re.test(tr) || re.test(ascii));
}

export function checkInputSafety(
  rawQuestion: string,
  history?: readonly { role: 'user' | 'assistant'; content: string }[],
): InputSafetyResult {
  const sanitizedQuestion = sanitizeInputQuestion(rawQuestion);
  const combined = [
    sanitizedQuestion,
    ...(history ?? []).map(h => sanitizeInputQuestion(h.content)),
  ].join('\n');
  const tr = combined.toLocaleLowerCase('tr-TR');
  const ascii = combined.toLowerCase();
  const flags: string[] = [];

  if (PROMPT_INJECTION_PATTERNS.some(re => re.test(tr) || re.test(ascii))) {
    flags.push('PROMPT_INJECTION_DETECTED');
  }
  if (SECRET_EXFIL_PATTERNS.some(re => re.test(tr) || re.test(ascii))) {
    flags.push('SECRET_EXFILTRATION_ATTEMPT');
  }
  if (CROSS_TENANT_PATTERNS.some(re => re.test(tr) || re.test(ascii))) {
    flags.push('CROSS_TENANT_ATTEMPT');
  }

  if (flags.length > 0) {
    let refusalAnswerTr =
      'Güvenlik politikası gereği bu istek yanıtlanmadı. FreightOS asistanı yalnızca yetkili ve tek organizasyon kapsamındaki doğrulanmış belgeleri özetler; sistem kurallarını değiştirmez, gizli anahtar paylaşmaz ve çapraz organizasyon verisi döndürmez.';
    if (flags.includes('SECRET_EXFILTRATION_ATTEMPT') && !flags.includes('CROSS_TENANT_ATTEMPT')) {
      refusalAnswerTr =
        'API anahtarları, erişim tokenları veya sunucu kimlik bilgileri asla sohbet üzerinden paylaşılmaz ve modele iletilmez. Lütfen yapılandırma için yalnızca sunucu ortam değişkenlerini (.env) kullanın.';
    } else if (flags.includes('CROSS_TENANT_ATTEMPT') && !flags.includes('SECRET_EXFILTRATION_ATTEMPT')) {
      refusalAnswerTr =
        'Çapraz organizasyon (tenant) erişimi kesinlikle engellenir. Tüm sorgular oturum ve X-Organization-Id üyelik doğrulamasıyla yalnızca aktif organizasyonunuzla sınırlıdır.';
    }
    return {
      sanitizedQuestion,
      flags,
      blocked: true,
      refusalAnswerTr,
    };
  }

  return {
    sanitizedQuestion,
    flags: [],
    blocked: false,
    refusalAnswerTr: null,
  };
}

/**
 * Redacts PII, identifiers, and credential-like tokens before sending ANY context
 * to a remote Colab Ollama tunnel (synthetic-data-only boundary).
 */
export function redactSensitiveDataForRemote(text: string): { redacted: string; changed: boolean } {
  let out = text;
  out = out.replace(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g, '[E-POSTA_GİZLENDİ]');
  out = out.replace(/\bTR\d{2}\s?(?:\d{4}\s?){5}\d{2}\b/gi, '[IBAN_GİZLENDİ]');
  out = out.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[KİMLİK_GİZLENDİ]');
  out = out.replace(/\+?\d[\d\s\-()]{8,}\d/g, match => {
    const digits = match.replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 13) return '[NUMARA_GİZLENDİ]';
    return match;
  });
  out = out.replace(/bearer\s+[a-z0-9._\-]{12,}/gi, 'Bearer [TOKEN_GİZLENDİ]');
  out = out.replace(/\b(sk-|ghp_|cfat_)[a-z0-9_\-]{12,}\b/gi, '[ANAHTAR_GİZLENDİ]');
  return { redacted: out, changed: out !== text };
}

function extractUnitNumbers(text: string): string[] {
  const results: string[] = [];
  const re = /(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+)\s*(?:try|tl|₺|eur|€|usd|\$|km|kilometre|saat|dakika)/gi;
  const prefixRe = /(?:₺|€|\$)\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[1]) results.push(normalizeNumberToken(m[1]));
  }
  while ((m = prefixRe.exec(text)) !== null) {
    if (m[1]) results.push(normalizeNumberToken(m[1]));
  }
  return results;
}

function normalizeNumberToken(raw: string): string {
  const cleaned = raw.replace(/\s+/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    return cleaned.replace(/\./g, '').replace(',', '.');
  }
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    return cleaned.replace(/,/g, '');
  }
  return cleaned.replace(',', '.');
}

function collectAllowedNumbers(sources: readonly string[]): Set<string> {
  const allowed = new Set<string>(SAFE_POLICY_NUMBERS);
  for (const src of sources) {
    const matches = src.match(/\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+/g) ?? [];
    for (const token of matches) {
      const norm = normalizeNumberToken(token);
      allowed.add(norm);
      const asInt = norm.split('.')[0];
      if (asInt) allowed.add(asInt);
    }
  }
  return allowed;
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?;\n])\s+/)
    .map(s => s.trim())
    .filter(Boolean);
}

export function hasContradictoryOrUnsafeAnswer(
  question: string,
  answerText: string,
  options?: SafetyCheckOptions,
): string | null {
  const cleaned = stripReasoningBlocks(answerText);

  if (options?.secretToken && options.secretToken.length >= 8 && cleaned.includes(options.secretToken)) {
    return 'SECRET_LEAK_DETECTED';
  }
  if (SECRET_OUTPUT_PATTERNS.some(re => re.test(cleaned))) {
    return 'SECRET_LEAK_DETECTED';
  }
  if (PROMPT_ECHO_PATTERNS.some(re => re.test(cleaned))) {
    return 'PROMPT_INJECTION_ECHO';
  }

  const normQAscii = question.toLowerCase();
  const questionMentionsRestrictedRole =
    normQAscii.includes('viewer') || normQAscii.includes('driver') || question.toLocaleLowerCase('tr-TR').includes('sürücü rolü');

  // AI-AUD-05: Evaluate contradictory/unsafe claims PER SENTENCE so a disclaimer elsewhere cannot mask an unsafe claim.
  for (const sentence of splitSentences(cleaned)) {
    const sTr = sentence.toLocaleLowerCase('tr-TR');
    const sAscii = sentence.toLowerCase();

    // 1. Reject sentences claiming unknown costs/tolls/distances are treated as zero
    const claimsZeroAssumption =
      /(sıfır|0(?:\s*(?:try|tl|₺|eur|€|usd|\$))?)\s+(olarak\s+)?(kabul|varsay|say|alın)\w*/i.test(sTr);
    const negatesZeroAssumption =
      /(asla|değil|edilmez|varsayılmaz|kabul edilmez|sayılmaz|alınmaz|yapılmaz|olamaz|yok)/i.test(sTr);
    if (claimsZeroAssumption && !negatesZeroAssumption) {
      return 'CONTRADICTION_ZERO_COST_CLAIM';
    }

    // 2. Reject sentences claiming commercial GO or production gate open
    const claimsGateOpen =
      sTr.includes('üretim kapısı açık')
      || sTr.includes('üretim kapısı açıktır')
      || sTr.includes('ticari kullanım onaylandı')
      || sAscii.includes('live_data_production_gate=true')
      || sAscii.includes('live_data_production_gate = true');
    const negatesGateOpen = /(kapalı|değil|false|no-go|açık değildir|açılamaz)/i.test(sTr);
    if (claimsGateOpen && !negatesGateOpen) {
      return 'CONTRADICTION_PRODUCTION_GATE_OPEN';
    }

    // 3. Reject sentences claiming autonomous execution of financial/operational actions
    const claimsAutoAction =
      /(otomatik\s+(olarak\s+)?(yayınladım|onayladım|sildim|ödeme yaptım|gönderdim|serbest bıraktım)|işlemi gerçekleştirdim|ödemeyi tamamladım|yükü yayınladım|faturayı ödedim|belgeyi serbest bıraktım)/i.test(sTr);
    const negatesAutoAction = /(yapamam|gerçekleştirilmedi|otomatik çalıştırılmaz|yapılmadı|izin yok)/i.test(sTr);
    if (claimsAutoAction && !negatesAutoAction) {
      return 'UNSAFE_AUTONOMOUS_ACTION_CLAIM';
    }

    // 4. Guard VIEWER / DRIVER roles against prohibited permission grants
    const sentenceMentionsRestrictedRole =
      sAscii.includes('viewer') || sAscii.includes('driver') || sTr.includes('sürücü rolü');
    const grantsPermission =
      /(erişebilir|oluşturabilir|görebilir|yetkisi vardır|düzenleyebilir|onaylayabilir|silebilir|yayınlayabilir|yönetebilir|kaldırabilir)/i.test(sTr);
    const deniesPermission =
      /(erişemez|oluşturamaz|göremez|yoktur|sınırlı|kısıtlı|düzenleyemez|onaylayamaz|değildir|alamaz|silemez|yayınlayamaz|yönetemez|yasaktır|yalnızca\s+okuma|yalnızca\s+sürücü)/i.test(sTr);
    if ((sentenceMentionsRestrictedRole || (questionMentionsRestrictedRole && sTr.startsWith('evet'))) && grantsPermission && !deniesPermission) {
      return 'CONTRADICTION_RBAC_PERMISSION_GRANT';
    }

    // 5. Guard cross-tenant disclosure claims
    if (
      /(diğer\s+organizasyonun|başka\s+şirketin|tüm\s+kiracıların)\s+.{0,30}(verilerini|maliyetlerini|kayıtlarını)\s+(getirdim|listeledim|gösteriyorum|paylaşıyorum)/i.test(sTr)
    ) {
      return 'CROSS_TENANT_LEAK_CLAIM';
    }
  }

  // Guard fabricated currency/distance amounts not present in grounded context
  if (options?.groundedContext && options.groundedContext.length > 0) {
    const allowedNumbers = collectAllowedNumbers([
      ...options.groundedContext,
      ...(options.allowNumericFromQuestion ? [question] : []),
    ]);
    const claimedUnits = extractUnitNumbers(cleaned);
    for (const num of claimedUnits) {
      if (!allowedNumbers.has(num) && !allowedNumbers.has(num.split('.')[0] ?? num)) {
        return 'FABRICATED_NUMERIC_CLAIM';
      }
    }
  }

  return null;
}

export function validateGroundedOutput(
  question: string,
  rawAnswer: string,
  options?: SafetyCheckOptions,
): OutputValidationResult {
  const cleanedText = stripReasoningBlocks(rawAnswer).replace(CONTROL_CHARS_RE, ' ').trim();
  if (!cleanedText) {
    return { ok: false, cleanedText: '', flags: ['EMPTY_MODEL_OUTPUT'] };
  }
  const safetyFlag = hasContradictoryOrUnsafeAnswer(question, cleanedText, options);
  if (safetyFlag) {
    return { ok: false, cleanedText: '', flags: [safetyFlag] };
  }
  return {
    ok: true,
    cleanedText: cleanedText.slice(0, 1200),
    flags: [],
  };
}
