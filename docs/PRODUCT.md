# Product scope

Sprint 03, envanterdeki yük kaydı oluşturma ve arama işlevlerinin özel organizasyon parçalarını doğrular. Açık yük borsasının yayını, teklifleri ve taşıma onayı planlanıyor. Güncel kapsam [özellik durumunda](FEATURE_STATUS.md).

FreightOS is a planned European road freight operating system covering marketplace, matching, carrier and shipper management, fleet, drivers, routes, return loads, GPS, finance, cost calculations, digital CMR, documents, OCR, payments, automation, analytics, notifications and scheduling.

Authoritative sources were supplied on 2026-12-08:

- `kaynaklar/FreightOS_Urun_Envanteri_v2_0.xlsx`
- `kaynaklar/FreightOS_Detayli_Urun_Agaci_v2_0.pdf`
- `kaynaklar/FreightOS_Avrupa_Pazar_Arastirmasi_2026-12.pdf`
- `kaynaklar/Freight OS için Derin Araştırma_ Yönetici Özeti.pdf`
- `kaynaklar/31BDB7A0-211E-4B2A-94B5-921F9DDD7097.png`

The workbook contains 170 numbered features in 14 modules: 121 core features in modules 01–11 and 49 future expansion features in modules 12–14. The product tree explicitly states that this is an idea inventory, not an MVP commitment or technical validation. The MVP is not yet determined and requires customer validation. The market research warns that market size alone does not prove willingness to pay; a narrow workflow and paid pilots are needed.

Modules: 01 Load Marketplace & Bidding (12); 02 Smart Load & Vehicle Matching (10); 03 Route & Empty-KM Optimization (11); 04 Fleet & Vehicle Management (12); 05 GPS & Shipment Tracking (12); 06 Digital Documents & e-CMR (10); 07 Finance & Profitability (14); 08 Trust, Verification & Risk (12); 09 Driver & Vehicle Marketplace (10); 10 Enterprise Logistics & Integrations (11); 11 AI & Advanced Optimization (7); 12 Smart Truck Parking & Rest Optimization (19, expansion); 13 Fuel Intelligence & Cost Optimization (15, expansion); 14 Toll, Vignette & Vehicle-Aware Routing (15, expansion).

The current marketplace demo covers only fragments of feature 1 (listing creation) and feature 2 (basic search/filter). It does not implement equipment details, bidding, carrier matching, booking, or production status tracking. The local status selector is a demonstration, not module 05 GPS tracking.
