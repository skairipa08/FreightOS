# FreightOS monetization strategy v1.0

Approved on 16 December 2026. The official launch date remains unset. The initial catalog uses TRY excluding VAT. Annual pricing is optional and starts at 20% off twelve monthly payments. No card, annual commitment, automatic paid conversion, automatic upgrade, overage charge or mandatory marketplace commission is required. Standard onboarding, data import and driver access remain free.

| Carrier | Powered vehicles | Monthly TRY |
|---|---:|---:|
| Solo | 1 | 499 |
| Fleet Starter | 2–5 | 1,500 |
| Fleet Pro | 6–10 | 3,000 |
| Fleet Business | 11–30 | 7,500 |
| Enterprise | 31+ | Quote |

| Shipper without fleet | Monthly publications | Monthly TRY |
|---|---:|---:|
| Free | 5 | 0 |
| Starter | 50 | 2,000 |
| Pro | 150 | 4,000 |
| Business | 350 | 7,500 |
| Corporate | 750 | 12,500 |
| Enterprise | 751+ | Quote |

## Programs and lifecycle

Founding pilots receive 120 days of standard premium from activation. Business trials last 30 days. Owners can activate a trial. The first eligible carrier operation also starts a trial for an organization without prior access. Solo enrollment runs from official launch through the following twelve months, excluding the anniversary. Each eligible organization receives 365 days from its own activation. Pilot administrators can override start and end dates, including a Solo exception before launch. Enter an effective start no later than now and a future end. A new grant supersedes the previous term for the same activity.

An organization can carry freight and publish loads. Each activity has its own term. The free publishing baseline also applies to mixed organizations pending a separate bundled pricing decision. No carrier plan is charged based on listing volume. Capacity recommendations use active powered units, excluding trailers. Solo promotional eligibility requires one powered vehicle in the organization's history, verified registration, country and a carrier activity. Owner, verified registration and Solo plate claims prevent repeat enrollment across accounts. A legitimate transfer or replacement requires review. Identity verification and investigation of coordinated abuse remain operational requirements.

Listings count once on first publication in a UTC calendar month. Each independently published recurring occurrence needs its own listing ID. Drafts, private freight records, edits, pauses and resumptions do not charge quota. The publication timestamp survives withdrawal. Reject additions above capacity and downgrades below use. Expiry preserves history, exports and driver records. Standard paid requests require a platform administrator to approve the exact quoted price and the owner to confirm. Enterprise and negotiated offers require a custom amount. Confirmation grants one fixed calendar term. Cancellation ends the selected entitlement immediately. No collection or renewal job runs.

## Administration

Apply migrations with pnpm db:migrate. Migration 202612160003_billing seeds the initial version exactly once. The public route is /pricing. Organization owners open Subscription & billing in /private-workspace. The API additionally checks the comma-separated BILLING_ADMIN_USER_IDS server allowlist for the platform center. Leave it empty to disable global administration. Never commit its values. Membership, session and origin checks remain in force.

Publish a new version to change the catalog. Input amounts use minor units of two-decimal currencies. Storage uses bytes, discounts use integer percentages and blank resource limits are uncapped. Issued terms retain their snapshots. Publishing a new catalog invalidates unaccepted offers. Coupons may target a customer and attribute a referral to another organization. A code can be redeemed once per tenant. Apply the annual discount before the coupon and round the final amount to the nearest minor unit. Partner revenue and optional fees are manual ledger entries with unique external references. They never initiate a transfer. Do not record sensitive payment data.

All billing commands require a UUID key. Reuse the key and payload for transport retries. The server scopes keys to the organization and command channel and records actor and audit IDs. Owner history and JSON export exclude internal costs and admin commands. The export includes freight, vehicles, trips, owned listings, finance entries and billing history. Documents retain their existing download controls.

## Boundaries

The production legal switches marketplace, rfq, freightPayments and regulated each require both policy approval and a separate server authorization. Their server keys use LEGAL_APPROVAL_ followed by the uppercase switch name. Leave all disabled. Existing development and test pilot permissions continue to govern isolated marketplace exercises. Payment and invoice adapters remain unbound. No legal approval is inferred from a subscription.

API counts reflect authorized organization-scoped HTTP attempts. Configured API caps protect fleet, matching, publication and document upload operations. Access to history and administration stays available. Storage sums retained document versions. SMS and actual infrastructure costs require attributed ledger inputs from authorized operators or a future trusted integration. No cost is inferred from unknown vendor rates.

## Reporting definitions

Report each currency separately. MRR sums active contract consideration normalized to months. ARR is twelve times MRR. Churn compares paying organizations thirty days ago with those retained today. Conversion divides ever-paying organizations by those with term history. CAC divides recorded acquisition spend by ever-paying organizations. Revenue LTV estimates monthly revenue per current paying organization divided by monthly churn. Unknown ratios and LTV without positive churn display as unavailable. Cost to serve sums attributed infrastructure entries from the last thirty days by organization. Cash uses recorded payments only. Missing cost or cash entries mean no recorded amount. These are management indicators, not audited financial statements.

## Legal TR · 16 December 2026

The previous non-production exception is superseded. Only test mode with a local freightos_test database bypasses release approvals. New bindingBookings and paidSubscriptions policy fields default to false. See [release boundaries](../legal/README.md). No live approval has been granted.
