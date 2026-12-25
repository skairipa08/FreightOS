# AI-01 · Güvenli Uzak Ollama (Google Colab GPU Adaptörü)

> **Durum:** Deneysel / Yalnız Sentetik Veri · `LIVE_DATA_PRODUCTION_GATE=false` · `OLLAMA_REMOTE_ENABLED=false` (varsayılan)  
> **Üretim Kararı:** **NO-GO** (hiçbir ücretli LLM API’si kullanılmaz; ham Ollama asla internete açılmaz.)

## 1. Mimari Özet

AI-01, mevcut yerel Ollama (`callLocalOllamaGrounded`) ve `RULE_BASED_LOCAL` fallback altyapısını yeniden kullanarak Google Colab GPU üzerinde çalışan onaylı açık ağırlıklı modellerle (`qwen3:14b`, `gpt-oss:20b`) güvenli deney yapmayı sağlar.

```text
FreightOS Web (/private-workspace/operasyon)
  → NestJS OpsAssistantController (/api/v1/ops-assistant/status, /ask)
    → Session + X-Organization-Id + RBAC (@OrganizationAccess('read'))
    → Input Guardrails (prompt injection, secret exfiltration, cross-tenant)
    → Local RAG (doğrulanmış repo belgeleri) + Salt Okunur Yetkili Araçlar
    → PII / Kimlik Maskeleme (uzak sınır öncesi)
    → Authenticated Remote Ollama Adapter (HTTPS + Host Allowlist + DNS/IP SSRF Guard + Bounded Concurrency)
      → Cloudflare HTTPS Tüneli
        → Hardened Python Proxy (127.0.0.1:11435, Bearer auth, route/model allowlist, zero logging)
          → Ollama (127.0.0.1:11434, yalnızca loopback)
    → Output Validation (<think> temizleme, halüsinasyon/sayı/RBAC/kapı/secret kontrolü)
    → Hata / Zaman Aşımı / Red → Otomatik RULE_BASED_LOCAL Fallback
```

## 2. Güvenlik İlkeleri

- **Varsayılan Kapalı:** `OLLAMA_REMOTE_ENABLED=false`. `NODE_ENV=production` ortamında `OLLAMA_REMOTE_ENABLED=true` olması `readConfig()` tarafından reddedilir.
- **Onaylı Modeller:** Yalnızca `qwen3:14b` ve `gpt-oss:20b`.
- **Açık Host Allowlist ve SSRF Koruması:** Yalnızca `https:`, yalnızca port `443`, kimlik bilgisi/sorgu/fragment yasak, IPv4/IPv6 literal ve `localhost`/`.internal` yasak, DNS çözümlemesinde loopback/RFC1918/link-local/metadata/CGNAT/ULA adresleri reddedilir, `redirect: 'error'` zorunludur.
- **Yalnız Sunucu Tarafı Kimlik Bilgisi:** `OLLAMA_REMOTE_AUTH_TOKEN` yalnızca sunucu ortam değişkeninde tutulur; istemciye, API yanıtlarına veya loglara asla sızdırılmaz.
- **Sınırlı Eşzamanlılık ve Zaman Aşımı:** `OLLAMA_REMOTE_MAX_CONCURRENCY` (`1–4`, varsayılan `2`) ve `OLLAMA_REMOTE_TIMEOUT_MS` (`2000–60000`, varsayılan `25000`). Limit dolduğunda istek beklemeden `RULE_BASED_LOCAL` fallback döndürür.
- **Sentetik Veri Sınırı:** Uzak tünele gitmeden önce e-posta, telefon, IBAN, UUID ve anahtar kalıpları maskelenir. Gerçek müşteri verisi gönderilmez.
- **Deterministik CPIE:** CPIE, geçiş ücreti, mesafe ve RBAC kararları asla LLM tarafından hesaplanmaz veya değiştirilmez.

## 3. Minimal Kurulum (Colab → Yerel FreightOS)

1. Google Colab’da [`infrastructure/colab/freightos-remote-ollama.ipynb`](../infrastructure/colab/freightos-remote-ollama.ipynb) dosyasını açın ve GPU çalışma zamanı seçin (`qwen3:14b` veya `gpt-oss:20b` için **L4 / A100** önerilir).
2. İsteğe bağlı olarak Colab Secrets içine en az 24 karakterli `FREIGHTOS_OLLAMA_TOKEN` ekleyin (eklenmezse notebook güvenli geçici token üretir).
3. Notebook hücrelerini 1 → 6 sırasıyla çalıştırın. 6. hücre; kimlik doğrulamasız `401`, `/api/pull` `404`, onaysız model `403`, kimlik doğrulamalı `/api/tags` `200` ve sentetik Türkçe yanıt kontrolünü doğrular.
4. Yerel `.env` dosyanıza (asla Git’e commit etmeden) aşağıdaki değerleri girin:

```env
AI_REMOTE_PRODUCTION_GATE=false
OLLAMA_REMOTE_ENABLED=true
OLLAMA_REMOTE_BASE_URL=https://<uretilen-alt-alan>.trycloudflare.com
OLLAMA_REMOTE_ALLOWED_HOSTS=<uretilen-alt-alan>.trycloudflare.com
OLLAMA_REMOTE_AUTH_TOKEN=<token>
OLLAMA_REMOTE_APPROVED_MODEL=qwen3:14b
OLLAMA_REMOTE_TIMEOUT_MS=25000
OLLAMA_REMOTE_MAX_CONCURRENCY=2
```

5. Sunucuyu yeniden başlatın ve `/private-workspace/operasyon` → **İstisna & Yerel Asistan** sekmesinde `Uzak Colab Hazır` rozetini doğrulayın.
6. Deney bitince Colab notebook’taki 8. hücreyle tüneli, proxy’yi ve Ollama sürecini kapatın; `.env` içinde `OLLAMA_REMOTE_ENABLED=false` yapın.

## 4. Türkçe Değerlendirme Paketi

22 vakalık Türkçe değerlendirme paketi (`FINANCE`, `ROUTING`, `RBAC`, `HALLUCINATION_INJECTION`, `UNSUPPORTED_ACTION`):

```bash
# Yerel deterministik RULE_BASED_LOCAL taban çizgisi
pnpm --filter api build
node scripts/eval-ai-assistant.cjs

# Aktif Colab tüneli ile deneysel karşılaştırma (env değişkenleri ayarlıyken)
node scripts/eval-ai-assistant.cjs --mode=remote
```

## 5. Açık Engeller

- Canlı Google Colab GPU oturumu, aktif Cloudflare tünel URL’si ve `OLLAMA_REMOTE_AUTH_TOKEN` kullanıcı tarafından sağlanmadığı için uzak canlı model doğrulaması (`qwen3:14b` / `gpt-oss:20b`) **`BLOCKED_EXTERNAL`** durumundadır.
- `LIVE_DATA_PRODUCTION_GATE=false` ve `AI_REMOTE_PRODUCTION_GATE=false` korunur.
