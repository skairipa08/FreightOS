# Observable checks and independent models

References resolve in TECHNICAL_REPORT.md. UNKNOWN Velocost internals throughout. No fitted proprietary coefficients.

## VERIFIED observations and arithmetic

F default 12 × 3,000 × 8/100 × 85.9 = TRY 247,392. Five percent rounded gives 12,370. After [6,1000,30,50] DOM still showed those values versus 90,000 and 4,500 predicted. Zero consumption also left the offline output unchanged. Reject sensitivity claims. This illustration cannot measure Savings Radar.

R economy 460 km in 310 min. TRY 1,170 + 330 + 49 + 370 + 490 = 2,409. Fuel 2,271 plus 2,409 = 4,680. At 74.87/L implied consumption is 6.59 L/100 km versus nominal 6.5. R fast 479 km, fuel 2,333 plus tolls 3,274 = 5,607. The 18 min gain breaks even at 927 × 60 / 18 = TRY 3,090/h. Rounded prices cannot isolate elevation, traffic or payload effects.

## INFERRED independent FreightOS pseudocode

Use Decimal and one dated reporting currency. Return UNAVAILABLE for missing required road legs. Surface incomplete inputs as PARTIAL and withhold comparative verdicts.

    for each truck provider leg:
        rate = interpolate(vehicle.emptyRate, vehicle.fullRate, payloadKg/capacityKg)
        litres = roadKm * rate/100
        # only for rates calibrated on level roads with validated ascent
        extraLitres = grossKg * 9.81 * positiveRiseM / (efficiency * joulesPerLitre)
        fuelCost = (litres + extraLitres + idleHours * idleLitresPerHour) * localPrice
        eta = providerDuration + nonEmbeddedDelay + legalBreaks + wait + service
        update payload after proof of delivery

Reject overweight or inconsistent units. Without ascent omit grade adjustment with a coverage flag. Never duplicate embedded delays. For full-to-full fills use 100 × intervening litres including closing fill but excluding opening fill / positive odometer delta. Reject resets and missing fills. Shrink observed/model ratio toward 1 using validated km/(validated km + prior km). Backtest by vehicle and season before activation.

KGM HGS motorcycle → 6, otherwise two axles split at 3200 mm (< → 1, else 2), three → 3, four/five → 4, six or more → 5. Missing dimensions needed for classification or invalid geometry → UNKNOWN. Match effective tariff by class, direction and entry/exit. Consume each included crossing once. Buy-cost estimate for a vignette applies only if required and no valid pass spans the traversal. UNKNOWN pass status blocks definitive totals.

    feasible = filter(roadMatrix, vehicleFit, driverShift, ADR, lift, temperature, units)
    for each order sorted by narrowest window:
        simulate each feasible vehicle/driver insertion and downstream windows
        include paid waiting, overtime, reefer hours, door cycles and vehicle activation
        retain rejection reason if none feasible
        choose least incremental objective then improve by feasible swaps
    on failure freeze completed prefix and restart from actual transfer point
    aboardNext = aboard - accepted + pickups  # rejected units stay aboard

Separate arrival, service start and completion. Learn median completion minus start by customer/equipment after excluding impossible timestamps. Keep queue separate. Without start, avoid training pure service time. Compare manual and optimized plans on identical served orders and snapshots. Report uncovered orders separately. Heuristic optimality UNKNOWN.

- TCO/km = (monthly insurance + taxes + depreciation + unique operating and incident costs) / verified km. Compare rental at equal km including excess fees and excluding replaced costs. Zero km leaves rate undefined.
- Margin = accepted revenue less stop-specific costs less shared costs weighted by onboard tonne-km. Reconcile rounding residual to greatest weight. Flag zero total weight. Allocate empty return under a declared policy.
- Faster option wins if hours saved × incremental time value exceeds additional cash cost. Avoid counting wages twice. Missed = chosen estimate minus feasible minimum. Realized estimate = frozen baseline minus reconciled actual for comparable completed work. Separate FX and fuel variances.
- Forecast each month as committed fixed plus recent variable cost/km × planned km. Validate rolling errors against last month. Driver incident cost per 10,000 km = 10000 × net loss / verified km, with small samples suppressed and exposure matched by vehicle.
- Parse origin, destination, time and vehicle into validated slots. Ask for ambiguous fields. Compute server-side, rank covered actions by avoidable cost, render templates with evidence and confidence. No model required.

UNKNOWN validation pending authorized sandbox. Hold route and snapshot constant, vary payload alone then elevation profile at matched distance, toggle toll avoidance and existing passes, move appointment by one minute and replay partial rejection. Compare line items, conservation and feasibility before fitting any parameter.

## RE-FIX-01 decision check

VERIFIED FreightOS 402996d only. Inspect routeEvidence and canRecommendRoute in packages/routing/src/cpie-bridge.ts. Feasible excludes violations and blocking closures. Covered requires verified truck confidence, core physical checks and complete toll evidence including nonzero legs. Cost competition also requires FULL scope, available cost and evidence above U. Price comparisons use Decimal. UNKNOWN equivalent Velocost logic.
