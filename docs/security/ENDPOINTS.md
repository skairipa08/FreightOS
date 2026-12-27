# Source endpoint inventory

Pinned source: `484ba73e5bbc0b28848c4d40538d1649c49a0d54`. The Nest API uses `/api/v1`. This is a decorator inventory for review and test planning. Handler behavior requires separate verification.

| Method | Source path template | Declaration |
|---|---|---|
| POST | `/api/v1/account/register` | [accounts.ts:162](../../apps/api/src/accounts.ts#L162) |
| POST | `/api/v1/account/verify/request` | [accounts.ts:169](../../apps/api/src/accounts.ts#L169) |
| POST | `/api/v1/account/verify` | [accounts.ts:176](../../apps/api/src/accounts.ts#L176) |
| POST | `/api/v1/account/password/forgot` | [accounts.ts:183](../../apps/api/src/accounts.ts#L183) |
| POST | `/api/v1/account/password/reset` | [accounts.ts:190](../../apps/api/src/accounts.ts#L190) |
| POST | `/api/v1/account/password/change` | [accounts.ts:197](../../apps/api/src/accounts.ts#L197) |
| GET | `/api/v1/account` | [accounts.ts:205](../../apps/api/src/accounts.ts#L205) |
| PATCH | `/api/v1/account` | [accounts.ts:210](../../apps/api/src/accounts.ts#L210) |
| GET | `/api/v1/account/sessions` | [accounts.ts:217](../../apps/api/src/accounts.ts#L217) |
| POST | `/api/v1/account/sessions/revoke-others` | [accounts.ts:222](../../apps/api/src/accounts.ts#L222) |
| GET | `/api/v1/health` | [app.ts:49](../../apps/api/src/app.ts#L49) |
| GET | `/api/v1/ready` | [app.ts:53](../../apps/api/src/app.ts#L53) |
| POST | `/api/v1/auth/login` | [auth.ts:114](../../apps/api/src/auth.ts#L114) |
| POST | `/api/v1/auth/logout` | [auth.ts:126](../../apps/api/src/auth.ts#L126) |
| GET | `/api/v1/auth/me` | [auth.ts:135](../../apps/api/src/auth.ts#L135) |
| GET | `/api/v1/billing/pricing` | [billing.ts:59](../../apps/api/src/billing.ts#L59) |
| GET | `/api/v1/billing` | [billing.ts:65](../../apps/api/src/billing.ts#L65) |
| GET | `/api/v1/billing/export` | [billing.ts:114](../../apps/api/src/billing.ts#L114) |
| GET | `/api/v1/billing/admin` | [billing.ts:137](../../apps/api/src/billing.ts#L137) |
| POST | `/api/v1/billing` | [billing.ts:176](../../apps/api/src/billing.ts#L176) |
| POST | `/api/v1/billing/admin` | [billing.ts:182](../../apps/api/src/billing.ts#L182) |
| GET | `/api/v1/catalog` | [catalog.ts:71](../../apps/api/src/catalog.ts#L71) |
| GET | `/api/v1/catalog/quality` | [catalog.ts:89](../../apps/api/src/catalog.ts#L89) |
| GET | `/api/v1/catalog/:id` | [catalog.ts:94](../../apps/api/src/catalog.ts#L94) |
| GET | `/api/v1/data-portability/templates/:dataset` | [data-portability.ts:953](../../apps/api/src/data-portability.ts#L953) |
| GET | `/api/v1/data-portability/customers` | [data-portability.ts:966](../../apps/api/src/data-portability.ts#L966) |
| GET | `/api/v1/data-portability/imports` | [data-portability.ts:973](../../apps/api/src/data-portability.ts#L973) |
| GET | `/api/v1/data-portability/imports/:id` | [data-portability.ts:980](../../apps/api/src/data-portability.ts#L980) |
| POST | `/api/v1/data-portability/imports/preview` | [data-portability.ts:987](../../apps/api/src/data-portability.ts#L987) |
| POST | `/api/v1/data-portability/imports/:id/commit` | [data-portability.ts:997](../../apps/api/src/data-portability.ts#L997) |
| GET | `/api/v1/data-portability/exports` | [data-portability.ts:1004](../../apps/api/src/data-portability.ts#L1004) |
| GET | `/api/v1/data-portability/exports/:id` | [data-portability.ts:1011](../../apps/api/src/data-portability.ts#L1011) |
| POST | `/api/v1/data-portability/exports` | [data-portability.ts:1018](../../apps/api/src/data-portability.ts#L1018) |
| POST | `/api/v1/data-portability/exports/:id/retry` | [data-portability.ts:1028](../../apps/api/src/data-portability.ts#L1028) |
| GET | `/api/v1/data-portability/exports/:id/download` | [data-portability.ts:1035](../../apps/api/src/data-portability.ts#L1035) |
| GET | `/api/v1/documents` | [documents-controller.ts:146](../../apps/api/src/documents-controller.ts#L146) |
| GET | `/api/v1/documents/retention-policies` | [documents-controller.ts:153](../../apps/api/src/documents-controller.ts#L153) |
| POST | `/api/v1/documents/retention-policies` | [documents-controller.ts:160](../../apps/api/src/documents-controller.ts#L160) |
| GET | `/api/v1/documents/download/:token` | [documents-controller.ts:176](../../apps/api/src/documents-controller.ts#L176) |
| POST | `/api/v1/documents/extractions/:jobId/approve` | [documents-controller.ts:192](../../apps/api/src/documents-controller.ts#L192) |
| POST | `/api/v1/documents` | [documents-controller.ts:209](../../apps/api/src/documents-controller.ts#L209) |
| GET | `/api/v1/documents/:id` | [documents-controller.ts:225](../../apps/api/src/documents-controller.ts#L225) |
| POST | `/api/v1/documents/:id/versions` | [documents-controller.ts:233](../../apps/api/src/documents-controller.ts#L233) |
| POST | `/api/v1/documents/:id/versions/:versionId/upload` | [documents-controller.ts:251](../../apps/api/src/documents-controller.ts#L251) |
| POST | `/api/v1/documents/:id/versions/:versionId/quarantine-release` | [documents-controller.ts:267](../../apps/api/src/documents-controller.ts#L267) |
| POST | `/api/v1/documents/:id/verify` | [documents-controller.ts:285](../../apps/api/src/documents-controller.ts#L285) |
| POST | `/api/v1/documents/:id/links` | [documents-controller.ts:303](../../apps/api/src/documents-controller.ts#L303) |
| POST | `/api/v1/documents/:id/shares` | [documents-controller.ts:321](../../apps/api/src/documents-controller.ts#L321) |
| POST | `/api/v1/documents/:id/shares/:shareId/revoke` | [documents-controller.ts:339](../../apps/api/src/documents-controller.ts#L339) |
| POST | `/api/v1/documents/:id/download-token` | [documents-controller.ts:352](../../apps/api/src/documents-controller.ts#L352) |
| POST | `/api/v1/documents/:id/anonymize` | [documents-controller.ts:369](../../apps/api/src/documents-controller.ts#L369) |
| POST | `/api/v1/documents/:id/extract` | [documents-controller.ts:387](../../apps/api/src/documents-controller.ts#L387) |
| GET | `/api/v1/documents/:id/extractions` | [documents-controller.ts:405](../../apps/api/src/documents-controller.ts#L405) |
| GET | `/api/v1/cmr` | [documents-controller.ts:419](../../apps/api/src/documents-controller.ts#L419) |
| POST | `/api/v1/cmr` | [documents-controller.ts:429](../../apps/api/src/documents-controller.ts#L429) |
| POST | `/api/v1/cmr/from-trip/:tripId` | [documents-controller.ts:445](../../apps/api/src/documents-controller.ts#L445) |
| GET | `/api/v1/cmr/:id` | [documents-controller.ts:462](../../apps/api/src/documents-controller.ts#L462) |
| POST | `/api/v1/cmr/:id/issue` | [documents-controller.ts:470](../../apps/api/src/documents-controller.ts#L470) |
| PATCH | `/api/v1/cmr/:id` | [documents-controller.ts:488](../../apps/api/src/documents-controller.ts#L488) |
| POST | `/api/v1/cmr/:id/amend` | [documents-controller.ts:505](../../apps/api/src/documents-controller.ts#L505) |
| POST | `/api/v1/cmr/:id/cancel` | [documents-controller.ts:523](../../apps/api/src/documents-controller.ts#L523) |
| POST | `/api/v1/cmr/:id/sign` | [documents-controller.ts:541](../../apps/api/src/documents-controller.ts#L541) |
| GET | `/api/v1/cmr/:id/pdf` | [documents-controller.ts:559](../../apps/api/src/documents-controller.ts#L559) |
| GET | `/api/v1/trips/:tripId/epod` | [documents-controller.ts:578](../../apps/api/src/documents-controller.ts#L578) |
| POST | `/api/v1/trips/:tripId/epod` | [documents-controller.ts:588](../../apps/api/src/documents-controller.ts#L588) |
| PATCH | `/api/v1/trips/:tripId/epod/:epodId/verify` | [documents-controller.ts:605](../../apps/api/src/documents-controller.ts#L605) |
| POST | `/api/v1/trips/:tripId/epod/:epodId/verify` | [documents-controller.ts:622](../../apps/api/src/documents-controller.ts#L622) |
| GET | `/api/v1/document-requirements/rules` | [documents-controller.ts:646](../../apps/api/src/documents-controller.ts#L646) |
| POST | `/api/v1/document-requirements/rules` | [documents-controller.ts:653](../../apps/api/src/documents-controller.ts#L653) |
| POST | `/api/v1/document-requirements/evaluate` | [documents-controller.ts:669](../../apps/api/src/documents-controller.ts#L669) |
| GET | `/api/v1/finance/invoices` | [documents-controller.ts:691](../../apps/api/src/documents-controller.ts#L691) |
| GET | `/api/v1/finance/invoices/trips/:tripId/comparison` | [documents-controller.ts:698](../../apps/api/src/documents-controller.ts#L698) |
| POST | `/api/v1/finance/invoices/reconcile` | [documents-controller.ts:708](../../apps/api/src/documents-controller.ts#L708) |
| POST | `/api/v1/finance/invoices` | [documents-controller.ts:724](../../apps/api/src/documents-controller.ts#L724) |
| POST | `/api/v1/finance/invoices/:id/reconcile` | [documents-controller.ts:740](../../apps/api/src/documents-controller.ts#L740) |
| POST | `/api/v1/finance/invoices/:id/payments` | [documents-controller.ts:758](../../apps/api/src/documents-controller.ts#L758) |
| POST | `/api/v1/finance/invoices/:id/void` | [documents-controller.ts:776](../../apps/api/src/documents-controller.ts#L776) |
| GET | `/api/v1/wait-disputes` | [documents-controller.ts:800](../../apps/api/src/documents-controller.ts#L800) |
| POST | `/api/v1/wait-disputes` | [documents-controller.ts:810](../../apps/api/src/documents-controller.ts#L810) |
| GET | `/api/v1/wait-disputes/:id` | [documents-controller.ts:826](../../apps/api/src/documents-controller.ts#L826) |
| POST | `/api/v1/wait-disputes/:id/events` | [documents-controller.ts:834](../../apps/api/src/documents-controller.ts#L834) |
| PATCH | `/api/v1/wait-disputes/:id/status` | [documents-controller.ts:852](../../apps/api/src/documents-controller.ts#L852) |
| POST | `/api/v1/wait-disputes/:id/post-fee` | [documents-controller.ts:869](../../apps/api/src/documents-controller.ts#L869) |
| GET | `/api/v1/tracking-links` | [documents-controller.ts:892](../../apps/api/src/documents-controller.ts#L892) |
| POST | `/api/v1/tracking` | [documents-controller.ts:902](../../apps/api/src/documents-controller.ts#L902) |
| POST | `/api/v1/tracking/:id/revoke` | [documents-controller.ts:918](../../apps/api/src/documents-controller.ts#L918) |
| GET | `/api/v1/tracking/:token` | [documents-controller.ts:927](../../apps/api/src/documents-controller.ts#L927) |
| GET | `/api/v1/driver-portal/trips/:tripId/links` | [driver-portal.ts:1061](../../apps/api/src/driver-portal.ts#L1061) |
| POST | `/api/v1/driver-portal/links` | [driver-portal.ts:1068](../../apps/api/src/driver-portal.ts#L1068) |
| POST | `/api/v1/driver-portal/links/:id/revoke` | [driver-portal.ts:1075](../../apps/api/src/driver-portal.ts#L1075) |
| GET | `/api/v1/driver-portal/sms-logs` | [driver-portal.ts:1082](../../apps/api/src/driver-portal.ts#L1082) |
| POST | `/api/v1/driver-portal/sms-document` | [driver-portal.ts:1092](../../apps/api/src/driver-portal.ts#L1092) |
| POST | `/api/v1/driver-portal/exchange` | [driver-portal.ts:1099](../../apps/api/src/driver-portal.ts#L1099) |
| GET | `/api/v1/driver-portal/session` | [driver-portal.ts:1107](../../apps/api/src/driver-portal.ts#L1107) |
| POST | `/api/v1/driver-portal/events` | [driver-portal.ts:1112](../../apps/api/src/driver-portal.ts#L1112) |
| POST | `/api/v1/driver-portal/documents` | [driver-portal.ts:1120](../../apps/api/src/driver-portal.ts#L1120) |
| POST | `/api/v1/driver-portal/delivery-proof` | [driver-portal.ts:1128](../../apps/api/src/driver-portal.ts#L1128) |
| GET | `/api/v1/drivers` | [drivers.ts:110](../../apps/api/src/drivers.ts#L110) |
| GET | `/api/v1/drivers/:id` | [drivers.ts:117](../../apps/api/src/drivers.ts#L117) |
| POST | `/api/v1/drivers` | [drivers.ts:125](../../apps/api/src/drivers.ts#L125) |
| PATCH | `/api/v1/drivers/:id` | [drivers.ts:132](../../apps/api/src/drivers.ts#L132) |
| GET | `/api/v1/finance/overview` | [finance.ts:28](../../apps/api/src/finance.ts#L28) |
| GET | `/api/v1/finance/cost-profiles` | [finance.ts:33](../../apps/api/src/finance.ts#L33) |
| POST | `/api/v1/finance/cost-profiles` | [finance.ts:38](../../apps/api/src/finance.ts#L38) |
| GET | `/api/v1/finance/estimates` | [finance.ts:45](../../apps/api/src/finance.ts#L45) |
| GET | `/api/v1/finance/estimates/:id` | [finance.ts:52](../../apps/api/src/finance.ts#L52) |
| POST | `/api/v1/finance/estimates/calculate` | [finance.ts:58](../../apps/api/src/finance.ts#L58) |
| POST | `/api/v1/finance/estimates` | [finance.ts:66](../../apps/api/src/finance.ts#L66) |
| POST | `/api/v1/finance/scenarios/compare` | [finance.ts:73](../../apps/api/src/finance.ts#L73) |
| GET | `/api/v1/finance/trips/:id/costs` | [finance.ts:81](../../apps/api/src/finance.ts#L81) |
| POST | `/api/v1/finance/trips/:id/costs` | [finance.ts:87](../../apps/api/src/finance.ts#L87) |
| GET | `/api/v1/finance/trips/:id/revenue` | [finance.ts:95](../../apps/api/src/finance.ts#L95) |
| POST | `/api/v1/finance/trips/:id/revenue` | [finance.ts:101](../../apps/api/src/finance.ts#L101) |
| PATCH | `/api/v1/finance/trips/:id/entries/:entryId/reversal` | [finance.ts:109](../../apps/api/src/finance.ts#L109) |
| GET | `/api/v1/finance/trips/:id/variance` | [finance.ts:119](../../apps/api/src/finance.ts#L119) |
| POST | `/api/v1/finance/trips/:id/reconcile` | [finance.ts:125](../../apps/api/src/finance.ts#L125) |
| GET | `/api/v1/freight-listings` | [freight-listings.ts:99](../../apps/api/src/freight-listings.ts#L99) |
| POST | `/api/v1/freight-listings` | [freight-listings.ts:106](../../apps/api/src/freight-listings.ts#L106) |
| GET | `/api/v1/freight-listings/:id` | [freight-listings.ts:113](../../apps/api/src/freight-listings.ts#L113) |
| PATCH | `/api/v1/freight-listings/:id` | [freight-listings.ts:121](../../apps/api/src/freight-listings.ts#L121) |
| GET | `/api/v1/live-data/status` | [controller.ts:29](../../apps/api/src/live-data/controller.ts#L29) |
| POST | `/api/v1/live-data/sync` | [controller.ts:40](../../apps/api/src/live-data/controller.ts#L40) |
| GET | `/api/v1/live-data/fx` | [controller.ts:58](../../apps/api/src/live-data/controller.ts#L58) |
| GET | `/api/v1/live-data/fuel` | [controller.ts:64](../../apps/api/src/live-data/controller.ts#L64) |
| GET | `/api/v1/live-data/tolls` | [controller.ts:71](../../apps/api/src/live-data/controller.ts#L71) |
| GET | `/api/v1/live-data/datasets` | [controller.ts:81](../../apps/api/src/live-data/controller.ts#L81) |
| GET | `/api/v1/live-data/toll-assets` | [controller.ts:87](../../apps/api/src/live-data/controller.ts#L87) |
| GET | `/api/v1/live-data/toll-gaps` | [controller.ts:93](../../apps/api/src/live-data/controller.ts#L93) |
| GET | `/api/v1/live-data/traffic` | [controller.ts:99](../../apps/api/src/live-data/controller.ts#L99) |
| GET | `/api/v1/live-data/weather` | [controller.ts:105](../../apps/api/src/live-data/controller.ts#L105) |
| GET | `/api/v1/live-data/fuel-coverage` | [controller.ts:111](../../apps/api/src/live-data/controller.ts#L111) |
| GET | `/api/v1/live-data/reference-bundle` | [controller.ts:117](../../apps/api/src/live-data/controller.ts#L117) |
| POST | `/api/v1/live-data/fuel/import` | [controller.ts:146](../../apps/api/src/live-data/controller.ts#L146) |
| GET | `/api/v1/manifests` | [manifest.ts:571](../../apps/api/src/manifest.ts#L571) |
| GET | `/api/v1/manifests/driver/tasks` | [manifest.ts:589](../../apps/api/src/manifest.ts#L589) |
| POST | `/api/v1/manifests/:id/driver-stop` | [manifest.ts:674](../../apps/api/src/manifest.ts#L674) |
| GET | `/api/v1/manifests/:id/candidates` | [manifest.ts:686](../../apps/api/src/manifest.ts#L686) |
| POST | `/api/v1/manifests/:id/candidates` | [manifest.ts:693](../../apps/api/src/manifest.ts#L693) |
| POST | `/api/v1/manifests` | [manifest.ts:890](../../apps/api/src/manifest.ts#L890) |
| POST | `/api/v1/manifests/:id/reorder` | [manifest.ts:923](../../apps/api/src/manifest.ts#L923) |
| POST | `/api/v1/manifests/:id/roads` | [manifest.ts:1067](../../apps/api/src/manifest.ts#L1067) |
| POST | `/api/v1/manifests/:id` | [manifest.ts:1307](../../apps/api/src/manifest.ts#L1307) |
| POST | `/api/v1/marketplace/listings/:id/estimates` | [marketplace-extras-controller.ts:21](../../apps/api/src/marketplace-extras-controller.ts#L21) |
| GET | `/api/v1/marketplace/estimates/:id` | [marketplace-extras-controller.ts:28](../../apps/api/src/marketplace-extras-controller.ts#L28) |
| GET | `/api/v1/marketplace/carriers` | [marketplace-extras-controller.ts:33](../../apps/api/src/marketplace-extras-controller.ts#L33) |
| GET | `/api/v1/marketplace/templates` | [marketplace-extras-controller.ts:40](../../apps/api/src/marketplace-extras-controller.ts#L40) |
| POST | `/api/v1/marketplace/templates` | [marketplace-extras-controller.ts:47](../../apps/api/src/marketplace-extras-controller.ts#L47) |
| POST | `/api/v1/marketplace/templates/:id/drafts` | [marketplace-extras-controller.ts:54](../../apps/api/src/marketplace-extras-controller.ts#L54) |
| GET | `/api/v1/marketplace/conversations` | [marketplace-extras-controller.ts:61](../../apps/api/src/marketplace-extras-controller.ts#L61) |
| GET | `/api/v1/marketplace/conversations/:id/messages` | [marketplace-extras-controller.ts:68](../../apps/api/src/marketplace-extras-controller.ts#L68) |
| POST | `/api/v1/marketplace/conversations/:id/messages` | [marketplace-extras-controller.ts:75](../../apps/api/src/marketplace-extras-controller.ts#L75) |
| PATCH | `/api/v1/marketplace/conversations/:id/read` | [marketplace-extras-controller.ts:82](../../apps/api/src/marketplace-extras-controller.ts#L82) |
| GET | `/api/v1/marketplace/notifications` | [marketplace-extras-controller.ts:90](../../apps/api/src/marketplace-extras-controller.ts#L90) |
| PATCH | `/api/v1/marketplace/notifications/:id/read` | [marketplace-extras-controller.ts:97](../../apps/api/src/marketplace-extras-controller.ts#L97) |
| GET | `/api/v1/marketplace/metrics` | [marketplace-extras-controller.ts:105](../../apps/api/src/marketplace-extras-controller.ts#L105) |
| GET | `/api/v1/marketplace/access` | [marketplace.ts:28](../../apps/api/src/marketplace.ts#L28) |
| GET | `/api/v1/marketplace/listings` | [marketplace.ts:33](../../apps/api/src/marketplace.ts#L33) |
| GET | `/api/v1/marketplace/listings/:id` | [marketplace.ts:40](../../apps/api/src/marketplace.ts#L40) |
| POST | `/api/v1/marketplace/listings` | [marketplace.ts:45](../../apps/api/src/marketplace.ts#L45) |
| PATCH | `/api/v1/marketplace/listings/:id` | [marketplace.ts:52](../../apps/api/src/marketplace.ts#L52) |
| PATCH | `/api/v1/marketplace/listings/:id/status` | [marketplace.ts:59](../../apps/api/src/marketplace.ts#L59) |
| PATCH | `/api/v1/marketplace/listings/:id/saved` | [marketplace.ts:66](../../apps/api/src/marketplace.ts#L66) |
| GET | `/api/v1/marketplace/bids` | [marketplace.ts:73](../../apps/api/src/marketplace.ts#L73) |
| GET | `/api/v1/marketplace/listings/:id/bids` | [marketplace.ts:80](../../apps/api/src/marketplace.ts#L80) |
| POST | `/api/v1/marketplace/listings/:id/bids` | [marketplace.ts:87](../../apps/api/src/marketplace.ts#L87) |
| GET | `/api/v1/marketplace/bids/:id` | [marketplace.ts:94](../../apps/api/src/marketplace.ts#L94) |
| POST | `/api/v1/marketplace/bids/:id/revisions` | [marketplace.ts:99](../../apps/api/src/marketplace.ts#L99) |
| PATCH | `/api/v1/marketplace/bids/:id/status` | [marketplace.ts:106](../../apps/api/src/marketplace.ts#L106) |
| POST | `/api/v1/marketplace/bids/:id/select` | [marketplace.ts:113](../../apps/api/src/marketplace.ts#L113) |
| GET | `/api/v1/marketplace/bookings` | [marketplace.ts:120](../../apps/api/src/marketplace.ts#L120) |
| PATCH | `/api/v1/marketplace/bookings/:id/confirm` | [marketplace.ts:127](../../apps/api/src/marketplace.ts#L127) |
| POST | `/api/v1/matching/search` | [matching.ts:1075](../../apps/api/src/matching.ts#L1075) |
| POST | `/api/v1/matching/evaluate` | [matching.ts:1083](../../apps/api/src/matching.ts#L1083) |
| POST | `/api/v1/matching/return-loads` | [matching.ts:1091](../../apps/api/src/matching.ts#L1091) |
| POST | `/api/v1/organization-management` | [organization-management.ts:267](../../apps/api/src/organization-management.ts#L267) |
| GET | `/api/v1/organization-management/profile` | [organization-management.ts:274](../../apps/api/src/organization-management.ts#L274) |
| PATCH | `/api/v1/organization-management/profile` | [organization-management.ts:279](../../apps/api/src/organization-management.ts#L279) |
| GET | `/api/v1/organization-management/team` | [organization-management.ts:286](../../apps/api/src/organization-management.ts#L286) |
| GET | `/api/v1/organization-management/invitations` | [organization-management.ts:291](../../apps/api/src/organization-management.ts#L291) |
| POST | `/api/v1/organization-management/invitations` | [organization-management.ts:296](../../apps/api/src/organization-management.ts#L296) |
| POST | `/api/v1/organization-management/invitations/accept` | [organization-management.ts:304](../../apps/api/src/organization-management.ts#L304) |
| POST | `/api/v1/organization-management/invitations/:id/resend` | [organization-management.ts:312](../../apps/api/src/organization-management.ts#L312) |
| POST | `/api/v1/organization-management/invitations/:id/revoke` | [organization-management.ts:319](../../apps/api/src/organization-management.ts#L319) |
| PATCH | `/api/v1/organization-management/team/:id` | [organization-management.ts:326](../../apps/api/src/organization-management.ts#L326) |
| POST | `/api/v1/organization-management/team/:id/remove` | [organization-management.ts:334](../../apps/api/src/organization-management.ts#L334) |
| GET | `/api/v1/organizations` | [organizations.ts:51](../../apps/api/src/organizations.ts#L51) |
| GET | `/api/v1/organizations/:id` | [organizations.ts:57](../../apps/api/src/organizations.ts#L57) |
| POST | `/api/v1/pilot/decision-evaluate` | [pilot.ts:827](../../apps/api/src/pilot.ts#L827) |
| GET | `/api/v1/pilot/decisions` | [pilot.ts:838](../../apps/api/src/pilot.ts#L838) |
| PATCH | `/api/v1/pilot/decisions/:id/outcome` | [pilot.ts:845](../../apps/api/src/pilot.ts#L845) |
| GET | `/api/v1/pilot/trips/:id/actuals` | [pilot.ts:857](../../apps/api/src/pilot.ts#L857) |
| GET | `/api/v1/pilot/calibration/proposals` | [pilot.ts:865](../../apps/api/src/pilot.ts#L865) |
| POST | `/api/v1/pilot/calibration/proposals` | [pilot.ts:872](../../apps/api/src/pilot.ts#L872) |
| PATCH | `/api/v1/pilot/calibration/proposals/:id/review` | [pilot.ts:888](../../apps/api/src/pilot.ts#L888) |
| GET | `/api/v1/pilot/metrics` | [pilot.ts:905](../../apps/api/src/pilot.ts#L905) |
| GET | `/api/v1/pilot/security-readiness` | [pilot.ts:912](../../apps/api/src/pilot.ts#L912) |
| GET | `/api/v1/receivables` | [receivables.ts:573](../../apps/api/src/receivables.ts#L573) |
| GET | `/api/v1/receivables/aging` | [receivables.ts:580](../../apps/api/src/receivables.ts#L580) |
| GET | `/api/v1/receivables/customer-profitability` | [receivables.ts:587](../../apps/api/src/receivables.ts#L587) |
| GET | `/api/v1/receivables/fleet-maintenance` | [receivables.ts:594](../../apps/api/src/receivables.ts#L594) |
| GET | `/api/v1/receivables/compliance-alerts` | [receivables.ts:601](../../apps/api/src/receivables.ts#L601) |
| POST | `/api/v1/receivables/compliance-alerts/generate` | [receivables.ts:608](../../apps/api/src/receivables.ts#L608) |
| POST | `/api/v1/receivables` | [receivables.ts:614](../../apps/api/src/receivables.ts#L614) |
| POST | `/api/v1/receivables/:id/payments` | [receivables.ts:621](../../apps/api/src/receivables.ts#L621) |
| POST | `/api/v1/receivables/:id/cancel` | [receivables.ts:632](../../apps/api/src/receivables.ts#L632) |
| GET | `/api/v1/routing/providers` | [routing.ts:1875](../../apps/api/src/routing.ts#L1875) |
| POST | `/api/v1/routing/geocode` | [routing.ts:1882](../../apps/api/src/routing.ts#L1882) |
| POST | `/api/v1/routing/calculate` | [routing.ts:1890](../../apps/api/src/routing.ts#L1890) |
| POST | `/api/v1/routing/tomtom-pair` | [routing.ts:1898](../../apps/api/src/routing.ts#L1898) |
| POST | `/api/v1/routing/tomtom-compare` | [routing.ts:1906](../../apps/api/src/routing.ts#L1906) |
| POST | `/api/v1/routing/return-compare` | [routing.ts:1914](../../apps/api/src/routing.ts#L1914) |
| GET | `/api/v1/routing/snapshots` | [routing.ts:1922](../../apps/api/src/routing.ts#L1922) |
| GET | `/api/v1/routing/snapshots/:id` | [routing.ts:1929](../../apps/api/src/routing.ts#L1929) |
| PATCH | `/api/v1/routing/snapshots/:snapshotId/tolls/:chargeEventId` | [routing.ts:1936](../../apps/api/src/routing.ts#L1936) |
| GET | `/api/v1/trips` | [trips.ts:371](../../apps/api/src/trips.ts#L371) |
| GET | `/api/v1/trips/context` | [trips.ts:378](../../apps/api/src/trips.ts#L378) |
| GET | `/api/v1/trips/overview` | [trips.ts:383](../../apps/api/src/trips.ts#L383) |
| POST | `/api/v1/trips/check` | [trips.ts:388](../../apps/api/src/trips.ts#L388) |
| POST | `/api/v1/trips/:id/check` | [trips.ts:396](../../apps/api/src/trips.ts#L396) |
| GET | `/api/v1/trips/:id/location` | [trips.ts:405](../../apps/api/src/trips.ts#L405) |
| POST | `/api/v1/trips/:id/location` | [trips.ts:411](../../apps/api/src/trips.ts#L411) |
| GET | `/api/v1/trips/:id` | [trips.ts:420](../../apps/api/src/trips.ts#L420) |
| POST | `/api/v1/trips` | [trips.ts:426](../../apps/api/src/trips.ts#L426) |
| PATCH | `/api/v1/trips/:id/status` | [trips.ts:433](../../apps/api/src/trips.ts#L433) |
| PATCH | `/api/v1/trips/:id` | [trips.ts:441](../../apps/api/src/trips.ts#L441) |
| GET | `/api/v1/trust/policies` | [trust-policies.ts:57](../../apps/api/src/trust-policies.ts#L57) |
| POST | `/api/v1/trust/policies` | [trust-policies.ts:74](../../apps/api/src/trust-policies.ts#L74) |
| GET | `/api/v1/trust/policies/admin` | [trust-policies.ts:110](../../apps/api/src/trust-policies.ts#L110) |
| POST | `/api/v1/trust/policies/admin` | [trust-policies.ts:139](../../apps/api/src/trust-policies.ts#L139) |
| GET | `/api/v1/trust/requests` | [trust-requests.ts:51](../../apps/api/src/trust-requests.ts#L51) |
| POST | `/api/v1/trust/requests` | [trust-requests.ts:61](../../apps/api/src/trust-requests.ts#L61) |
| GET | `/api/v1/trust/requests/admin` | [trust-requests.ts:82](../../apps/api/src/trust-requests.ts#L82) |
| POST | `/api/v1/trust/requests/admin` | [trust-requests.ts:95](../../apps/api/src/trust-requests.ts#L95) |
| GET | `/api/v1/trust/requests/:id/export` | [trust-requests.ts:122](../../apps/api/src/trust-requests.ts#L122) |
| GET | `/api/v1/security/status` | [trust-security.ts:162](../../apps/api/src/trust-security.ts#L162) |
| POST | `/api/v1/security/enroll` | [trust-security.ts:204](../../apps/api/src/trust-security.ts#L204) |
| POST | `/api/v1/security/challenge` | [trust-security.ts:231](../../apps/api/src/trust-security.ts#L231) |
| POST | `/api/v1/security/propose` | [trust-security.ts:299](../../apps/api/src/trust-security.ts#L299) |
| POST | `/api/v1/security/decide` | [trust-security.ts:325](../../apps/api/src/trust-security.ts#L325) |
| GET | `/api/v1/trust/verification` | [trust-verification.ts:55](../../apps/api/src/trust-verification.ts#L55) |
| GET | `/api/v1/trust/verification/reviews` | [trust-verification.ts:67](../../apps/api/src/trust-verification.ts#L67) |
| POST | `/api/v1/trust/verification/reviews` | [trust-verification.ts:98](../../apps/api/src/trust-verification.ts#L98) |
| GET | `/api/v1/vehicles` | [vehicles.ts:199](../../apps/api/src/vehicles.ts#L199) |
| GET | `/api/v1/vehicles/:id` | [vehicles.ts:206](../../apps/api/src/vehicles.ts#L206) |
| POST | `/api/v1/vehicles` | [vehicles.ts:214](../../apps/api/src/vehicles.ts#L214) |
| PATCH | `/api/v1/vehicles/:id` | [vehicles.ts:221](../../apps/api/src/vehicles.ts#L221) |
| GET | `/api/v1/vehicles/:id/odometer` | [vehicles.ts:229](../../apps/api/src/vehicles.ts#L229) |
| POST | `/api/v1/vehicles/:id/odometer` | [vehicles.ts:237](../../apps/api/src/vehicles.ts#L237) |
| POST | `/api/v1/vehicles/:id/odometer/correction` | [vehicles.ts:245](../../apps/api/src/vehicles.ts#L245) |

Swagger UI and generated OpenAPI are conditionally mounted from [app.ts](../../apps/api/src/app.ts#L201) outside production. Implicit HEAD, CORS OPTIONS, and Next.js framework internals are outside the decorator count.

## Next.js app pages

| Source route | Declaration |
|---|---|
| `/accept-invitation` | [page](../../apps/web/src/app/(accounts)/accept-invitation/page.tsx) |
| `/forgot-password` | [page](../../apps/web/src/app/(accounts)/forgot-password/page.tsx) |
| `/login` | [page](../../apps/web/src/app/(accounts)/login/page.tsx) |
| `/onboarding` | [page](../../apps/web/src/app/(accounts)/onboarding/page.tsx) |
| `/pilot-baslangic` | [page](../../apps/web/src/app/(accounts)/pilot-baslangic/page.tsx) |
| `/register` | [page](../../apps/web/src/app/(accounts)/register/page.tsx) |
| `/reset-password` | [page](../../apps/web/src/app/(accounts)/reset-password/page.tsx) |
| `/verify-email` | [page](../../apps/web/src/app/(accounts)/verify-email/page.tsx) |
| `/[slug]` | [page](../../apps/web/src/app/[slug]/page.tsx) |
| `/app/[section]` | [page](../../apps/web/src/app/app/[section]/page.tsx) |
| `/app` | [page](../../apps/web/src/app/app/page.tsx) |
| `/driver/[token]` | [page](../../apps/web/src/app/driver/[token]/page.tsx) |
| `/legal/[policy]` | [page](../../apps/web/src/app/legal/[policy]/page.tsx) |
| `/legal` | [page](../../apps/web/src/app/legal/page.tsx) |
| `/` | [page](../../apps/web/src/app/page.tsx) |
| `/pricing` | [page](../../apps/web/src/app/pricing/page.tsx) |
| `/private-workspace` | [page](../../apps/web/src/app/private-workspace/page.tsx) |
| `/track/[token]` | [page](../../apps/web/src/app/track/[token]/page.tsx) |
| `/track` | [page](../../apps/web/src/app/track/page.tsx) |
| `/trust` | [page](../../apps/web/src/app/trust/page.tsx) |
