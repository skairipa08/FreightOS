# Feature status

Status vocabulary: Planned · UI prototype · Functional demo · Backend integrated · Tested · Production ready.

| Capability | Status | Notes |
|---|---|---|
| Marketing homepage and routes | UI prototype | Sprint 02 özgün ürün hikâyesi ve ayrı sayfa kompozisyonları; demo/planlanan ayrımı açık, erken erişim kaydı yok. |
| Responsive workspace navigation and theme | Functional demo | Local browser preference. |
| English, Turkish, German navigation | UI prototype | Language selector exists; full translations absent. |
| Operational overview | UI prototype | Sample kayıtlarından türeyen operasyon şeridi ve koridor listesi; uyarılar canlı değil, rota haritası yok. |
| Freight marketplace | Functional demo | Local create, edit, basic filter, sort, pagination with TanStack Table and mobile cards. Partial coverage of inventory features 1–2 only. |
| Shipment status change | Functional demo | Local browser persistence. |
| Fleet, drivers, route, tracking, finance, documents, notifications, settings | Planned | Route shells explain status. |
| API, auth, GPS, payments, contact capture | Planned | No integration. |

Sprint 01 adds browser regression checks and an axe accessibility gate for the demo. This does not elevate any inventory capability to production ready. Motion transitions, Tailwind utilities and Radix-backed dialog focus management are used in the web workspace.
