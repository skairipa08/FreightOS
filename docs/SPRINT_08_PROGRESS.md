# Sprint 08 · İlerleme Kaydı

## Kapsam ve Hedef
Akıllı Eşleştirme, Dönüş Yükleri ve Ekonomik Karar Motoru (Smart Matching, Return Loads & Economic Decision Engine) — deterministik, kural tabanlı, açıklanabilir yük önerileri, dönüş yükü ekonomik katkı analizi ve `@freightos/cpie` entegrasyonu.

## Aşamalar

| Aşama | Açıklama | Sorumlu | Durum |
|---|---|---|---|
| Başlangıç | Sprint 07.5 senkronizasyonu (`6410f64`), `sprint/08-smart-matching` dalı, `AGENTS.md` ve `AGENT_HANDOFF.md` güncellemesi | Ana ajan | Tamamlandı |
| A | Mevcut veri sözleşmeleri, mimari sınırlar ve eşleştirme kuralları | Ana ajan | Devam ediyor |
| B | Saf eşleştirme motoru (`@freightos/matching`), kriterler ve ekonomik sıralama | Ana ajan | Bekliyor |
| C | PostgreSQL şeması/migration, toplu sorgular ve NestJS `MatchingModule` | Alt ajan / Ana ajan | Bekliyor |
| D | Eşleştirme arayüzü, dönüş yükleri, kaynak zaman çizelgesi (Gantt) ve demo adaptörü | Alt ajan / Ana ajan | Bekliyor |
| E | Birim, property-based, entegrasyon, migration, E2E testleri ve 50.000 ilan performans testi | Alt ajan / Ana ajan | Bekliyor |
| F | Nihai kod inceleme, güvenlik/lisans denetimi, görsel kanıtlar, `SPRINT_08_REPORT.md` ve taslak PR | Ana ajan | Bekliyor |

## Notlar
- `apps/web/next-env.d.ts` üzerindeki yerel değişiklik korunmaktadır; commit'lere alınmayacaktır.
- Prisma 6 ve PostgreSQL 17/PostGIS 3.5 mimarisi korunmaktadır.
- LLM/ML tabanlı karar motoru, otomatik teklif/rezervasyon veya sahte GPS/rota üretimi yapılmamaktadır.
