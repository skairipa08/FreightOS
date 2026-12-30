import { drawbarPayload, occupancy } from './consolidation';
import type { MatchingReason } from '@freightos/contracts';
import type {
  EligibilityEvaluationResult,
  MatchingDriverInput,
  MatchingEvaluationOptions,
  MatchingListingInput,
  MatchingTripWindow,
  MatchingVehicleInput,
  TrailerKind,
} from './types';

const CLOSED_TRIP_STATUSES = new Set(['COMPLETED', 'CANCELLED']);
const ACTIVE_EXECUTING_STATUSES = new Set(['DISPATCHED', 'LOADING', 'IN_TRANSIT']);

/**
 * Half-open interval overlap check [a1, b1) vs [a2, b2).
 * Exact adjacent intervals [t0, t1) and [t1, t2) do NOT overlap.
 */
export function hasTimeOverlap(a1Ms: number, b1Ms: number, a2Ms: number, b2Ms: number): boolean {
  return a1Ms < b2Ms && a2Ms < b1Ms;
}

function inferTrailerKind(vehicle: MatchingVehicleInput | null): TrailerKind | null {
  if (!vehicle) return null;
  if (vehicle.trailerKind) return vehicle.trailerKind;
  const eq = vehicle.equipment?.trim().toUpperCase();
  if (!eq) return null;
  if (eq.includes('REEFER') || eq.includes('FRIGO') || eq.includes('SOĞUT')) return 'REEFER';
  if (eq.includes('CURTAINSIDER') || eq.includes('TENTELİ') || eq.includes('TENTELI')) return 'CURTAINSIDER';
  if (eq.includes('MEGA')) return 'MEGA';
  if (eq.includes('BOX') || eq.includes('KAPALI')) return 'BOX';
  if (eq.includes('FLATBED') || eq.includes('PLATFORM')) return 'FLATBED';
  if (eq.includes('TIPPER') || eq.includes('DAMPER')) return 'TIPPER';
  if (eq.includes('TANK')) return 'TANKER';
  if (eq.includes('SILO')) return 'SILO';
  if (eq.includes('CONTAINER')) return 'CONTAINER';
  if (eq.includes('LOW_LOADER') || eq.includes('LOWBED')) return 'LOWBED';
  if (eq.includes('CAR_CARRIER')) return 'CAR_CARRIER';
  return null;
}

function isReeferCapable(vehicle: MatchingVehicleInput, trailer: MatchingVehicleInput | null): boolean {
  const unit = trailer ?? vehicle;
  const kind = inferTrailerKind(unit);
  if (kind === 'REEFER') return true;
  const eq = unit.equipment?.toLowerCase() ?? '';
  return eq.includes('reefer') || eq.includes('frigo') || eq.includes('soğut') || eq.includes('kühl');
}

function normalizeLicenseClass(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

type LicenseCompatibility = 'COMPATIBLE' | 'INCOMPATIBLE' | 'UNVERIFIED';

function evaluateDriverLicenseCompatibility(
  driver: MatchingDriverInput,
  vehicle: MatchingVehicleInput,
  trailer: MatchingVehicleInput | null,
  listingWeightKg: number,
): LicenseCompatibility {
  const lc = normalizeLicenseClass(driver.licenseClass);
  const knownClasses = new Set(['B', 'BE', 'C1', 'C1E', 'C', 'CE']);
  if (!lc || !knownClasses.has(lc)) {
    return 'UNVERIFIED';
  }

  if(trailer&&vehicle.type!=='TRACTOR')return ['BE','CE','C1E'].includes(lc)?'UNVERIFIED':'INCOMPATIBLE';
  if (vehicle.type === 'TRACTOR' && trailer) {
    // Articulated tractor + semi-trailer combination requires CE
    return lc === 'CE' ? 'COMPATIBLE' : 'INCOMPATIBLE';
  }

  if (vehicle.type === 'TRACTOR' && !trailer) {
    return lc === 'C' || lc === 'CE' ? 'COMPATIBLE' : 'INCOMPATIBLE';
  }

  if (vehicle.type === 'RIGID') {
    if (lc === 'C' || lc === 'CE') return 'COMPATIBLE';
    if (lc === 'C1' || lc === 'C1E') {
      const gross = vehicle.technicalMaxGrossKg ?? null;
      if (gross !== null && gross <= 7500) return 'COMPATIBLE';
      if (listingWeightKg <= 3500 && vehicle.payloadKg !== null && vehicle.payloadKg <= 4000) return 'UNVERIFIED';
      return 'INCOMPATIBLE';
    }
    return 'INCOMPATIBLE';
  }

  const gross=vehicle.technicalMaxGrossKg;
  if(!gross)return 'UNVERIFIED';
  if(gross>3500&&['B','BE'].includes(lc))return 'INCOMPATIBLE';
  if(gross>7500&&['C1','C1E'].includes(lc))return 'INCOMPATIBLE';
  return 'COMPATIBLE';
}

function addReason(
  reasons: MatchingReason[],
  code: string,
  severity: MatchingReason['severity'],
  dimension: MatchingReason['dimension'],
  message: string,
  details?: Record<string, unknown>,
) {
  reasons.push({ code, severity, dimension, message, ...(details ? { details } : {}) });
}

export function evaluateEligibility(params: {
  listing: MatchingListingInput;
  vehicle: MatchingVehicleInput;
  trailer: MatchingVehicleInput | null;
  driver: MatchingDriverInput | null;
  openTrips: readonly MatchingTripWindow[];
  options: MatchingEvaluationOptions;
}): EligibilityEvaluationResult {
  const { listing, vehicle, trailer, driver, openTrips, options } = params;
  const reasons: MatchingReason[] = [];
  const missingFields: string[] = [];
  const nowMs = Date.parse(options.nowIso);
  const terms = listing.terms;
  const deadlineMs = Date.parse(terms.deadline);
  const pickupStartMs = Date.parse(terms.pickup.start);
  const pickupEndMs = Date.parse(terms.pickup.end);
  const deliveryStartMs = Date.parse(terms.delivery.start);
  const deliveryEndMs = Date.parse(terms.delivery.end);

  // 1. Access & ownership check
  if (listing.organizationId === options.organizationId) {
    addReason(reasons, 'OWN_LISTING', 'HARD_FAIL', 'ACCESS', 'Own organization listings cannot be matched as carrier opportunities.');
  } else if (listing.recipientId !== null && listing.recipientId !== options.organizationId) {
    addReason(reasons, 'UNAUTHORIZED_DIRECT_REQUEST', 'HARD_FAIL', 'ACCESS', 'Direct request is addressed to another carrier organization.');
  } else {
    addReason(reasons, 'ACCESS_ALLOWED', 'PASS', 'ACCESS', 'Listing access scope verified.');
  }

  // 2. Listing active & open
  if (listing.status !== 'PUBLISHED') {
    addReason(reasons, 'LISTING_NOT_PUBLISHED', 'HARD_FAIL', 'LISTING_STATUS', 'Listing is not published.', { status: listing.status });
  } else if (!Number.isFinite(deadlineMs) || deadlineMs <= nowMs) {
    addReason(reasons, 'LISTING_EXPIRED', 'HARD_FAIL', 'LISTING_STATUS', 'Listing bidding deadline has passed.');
  } else {
    addReason(reasons, 'LISTING_OPEN', 'PASS', 'LISTING_STATUS', 'Listing is active and open for bidding.');
  }

  const drawbar=!!trailer&&vehicle.type!=='TRACTOR';
  const towing=drawbar&&trailer?drawbarPayload({...vehicle,maxGrossKg:vehicle.technicalMaxGrossKg,maxCombinationKg:vehicle.technicalMaxCombinationKg},
    {...trailer,maxGrossKg:trailer.technicalMaxGrossKg}):null;
  // 3. Vehicle & trailer combination rules
  if (vehicle.type === 'TRAILER') {
    addReason(reasons, 'MOTOR_VEHICLE_REQUIRED', 'HARD_FAIL', 'VEHICLE_TYPE', 'Primary unit must be a motor vehicle (tractor, rigid, or van).');
  } else if (vehicle.type === 'TRACTOR' && !trailer) {
    addReason(reasons, 'TRAILER_REQUIRED_FOR_TRACTOR', 'HARD_FAIL', 'TRAILER', 'A compatible trailer must be selected for a tractor.');
  } else if ((drawbar&&!towing)||(!drawbar&&trailer?.space?.couplingRef)) {
    addReason(reasons, 'TRAILER_NOT_ALLOWED_FOR_UNIT', 'HARD_FAIL', 'TRAILER', 'Coupling evidence or combination capacity is missing or incompatible.');
  } else if (trailer && trailer.type !== 'TRAILER') {
    addReason(reasons, 'INVALID_TRAILER_ASSET', 'HARD_FAIL', 'TRAILER', 'Selected coupled asset is not a trailer.');
  }

  if (terms.vehicleType && terms.vehicleType !== vehicle.type) {
    addReason(reasons, 'VEHICLE_TYPE_MISMATCH', 'HARD_FAIL', 'VEHICLE_TYPE', 'Vehicle category does not match listing requirement.', {
      required: terms.vehicleType,
      actual: vehicle.type,
    });
  } else if (vehicle.type !== 'TRAILER') {
    addReason(reasons, 'VEHICLE_TYPE_MATCHED', 'PASS', 'VEHICLE_TYPE', 'Vehicle category matches listing requirement.');
  }

  // 4. Trailer kind requirement
  const actualTrailerKind = inferTrailerKind(trailer);
  if (terms.trailerKind) {
    if (!trailer && vehicle.type === 'TRACTOR') {
      addReason(reasons, 'TRAILER_KIND_MISSING_UNIT', 'HARD_FAIL', 'TRAILER', 'Listing requires a specific trailer type, but no trailer is assigned.');
    } else if (trailer) {
      if (actualTrailerKind === null) {
        missingFields.push('trailerKind');
        addReason(reasons, 'TRAILER_KIND_UNKNOWN', 'MISSING_DATA', 'TRAILER', 'Trailer type is not recorded; eligibility is conditional.', {
          required: terms.trailerKind,
        });
      } else if (actualTrailerKind !== terms.trailerKind) {
        addReason(reasons, 'TRAILER_KIND_MISMATCH', 'HARD_FAIL', 'TRAILER', 'Trailer type does not match listing requirement.', {
          required: terms.trailerKind,
          actual: actualTrailerKind,
        });
      } else {
        addReason(reasons, 'TRAILER_KIND_MATCHED', 'PASS', 'TRAILER', 'Trailer type matches listing requirement.');
      }
    } else if (!trailer && vehicle.type !== 'TRACTOR') {
      addReason(reasons, 'TRAILER_KIND_NOT_TRACTOR', 'HARD_FAIL', 'TRAILER', 'Listing requires a trailer type; selected motor vehicle cannot couple a trailer.', {
        required: terms.trailerKind,
      });
    }
  }

  if (terms.shipment) {
    const carrying = trailer ?? vehicle;
    const fit = occupancy({ ...carrying, tareKg: trailer ? null : carrying.space?.operatingTareKg,
      grossKg: trailer ? vehicle.technicalMaxCombinationKg : vehicle.technicalMaxGrossKg }, [terms]);
    for (const reason of fit.hard) addReason(reasons, reason, 'HARD_FAIL', 'CAPACITY', reason);
    for (const reason of fit.review) addReason(reasons, reason, 'MISSING_DATA', 'CAPACITY', reason);
  }

  // 5. Capacity: keep tractor payload, trailer payload, technical max combination weight, and legal payload distinct.
  // Unknown critical capacity NEVER means unlimited.
  const tractorPayloadKg = vehicle.type === 'TRAILER' ? null : drawbar?towing:vehicle.payloadKg;
  const trailerPayloadKg = trailer ? trailer.payloadKg : null;
  const technicalMaxCombinationKg = vehicle.technicalMaxCombinationKg ?? trailer?.technicalMaxCombinationKg ?? null;

  let effectivePayloadKg: number | null = null;
  let missingCriticalPayload = false;
  if(drawbar){effectivePayloadKg=towing;}else if (vehicle.type === 'TRACTOR' && trailer) {
    if (trailerPayloadKg === null) {
      missingCriticalPayload = true;
      effectivePayloadKg = null;
    } else if (tractorPayloadKg !== null) {
      effectivePayloadKg = Math.min(tractorPayloadKg, trailerPayloadKg);
    } else if (technicalMaxCombinationKg !== null) {
      effectivePayloadKg = trailerPayloadKg;
    } else {
      missingCriticalPayload = true;
      effectivePayloadKg = null;
    }
  } else {
    effectivePayloadKg = vehicle.payloadKg;
    if (effectivePayloadKg === null) missingCriticalPayload = true;
  }

  if (
    (tractorPayloadKg !== null && tractorPayloadKg < terms.weightKg)
    || (trailerPayloadKg !== null && trailerPayloadKg < terms.weightKg)
    || (effectivePayloadKg !== null && effectivePayloadKg < terms.weightKg)
    || (vehicle.type === 'TRACTOR' && trailer && technicalMaxCombinationKg !== null && terms.weightKg >= technicalMaxCombinationKg)
  ) {
    addReason(reasons, 'PAYLOAD_CAPACITY_EXCEEDED', 'HARD_FAIL', 'CAPACITY', 'Cargo weight exceeds registered tractor or trailer payload capacity.', {
      requiredKg: terms.weightKg,
      tractorPayloadKg,
      trailerPayloadKg,
      effectivePayloadKg: effectivePayloadKg ?? Math.min(tractorPayloadKg ?? Infinity, trailerPayloadKg ?? Infinity),
      technicalMaxCombinationKg,
    });
  } else if (missingCriticalPayload || effectivePayloadKg === null) {
    missingFields.push('payloadKg');
    addReason(reasons, 'PAYLOAD_UNKNOWN', 'MISSING_DATA', 'CAPACITY', 'Critical tractor or trailer payload capacity (kg) is missing; unknown capacity is not treated as unlimited.', {
      tractorPayloadKg,
      trailerPayloadKg,
      technicalMaxCombinationKg,
    });
  } else {
    addReason(reasons, 'PAYLOAD_CAPACITY_OK', 'PASS', 'CAPACITY', 'Registered payload capacity covers listing weight.', {
      requiredKg: terms.weightKg,
      tractorPayloadKg,
      trailerPayloadKg,
      effectivePayloadKg,
      technicalMaxCombinationKg,
    });
  }

  const carryingUnit = trailer ?? vehicle;
  const effectiveVolumeM3 = carryingUnit.volumeM3;
  if (terms.volumeM3 !== null) {
    if (effectiveVolumeM3 === null) {
      missingFields.push('volumeM3');
      addReason(reasons, 'VOLUME_UNKNOWN', 'MISSING_DATA', 'CAPACITY', 'Listing specifies cargo volume (m3), but asset volume capacity is missing.');
    } else if (effectiveVolumeM3 < terms.volumeM3) {
      addReason(reasons, 'VOLUME_CAPACITY_EXCEEDED', 'HARD_FAIL', 'CAPACITY', 'Cargo volume exceeds registered m3 capacity.', {
        requiredM3: terms.volumeM3,
        actualM3: effectiveVolumeM3,
      });
    } else {
      addReason(reasons, 'VOLUME_CAPACITY_OK', 'PASS', 'CAPACITY', 'Volume capacity is sufficient.');
    }
  }

  const effectivePallets = carryingUnit.pallets;
  if (terms.pallets !== null) {
    if (effectivePallets === null) {
      missingFields.push('pallets');
      addReason(reasons, 'PALLETS_UNKNOWN', 'MISSING_DATA', 'CAPACITY', 'Listing specifies pallet count, but asset pallet capacity is missing.');
    } else if (effectivePallets < terms.pallets) {
      addReason(reasons, 'PALLET_CAPACITY_EXCEEDED', 'HARD_FAIL', 'CAPACITY', 'Cargo pallet count exceeds registered pallet capacity.', {
        requiredPallets: terms.pallets,
        actualPallets: effectivePallets,
      });
    } else {
      addReason(reasons, 'PALLET_CAPACITY_OK', 'PASS', 'CAPACITY', 'Pallet capacity is sufficient.');
    }
  }

  // 6. Equipment requirement
  const actualEquipment = carryingUnit.equipment?.trim() || vehicle.equipment?.trim() || null;
  if (terms.equipment) {
    if (!actualEquipment) {
      missingFields.push('equipment');
      addReason(reasons, 'EQUIPMENT_UNKNOWN', 'MISSING_DATA', 'EQUIPMENT', 'Listing specifies equipment requirements, but asset equipment data is missing.');
    } else if (!actualEquipment.toLowerCase().includes(terms.equipment.toLowerCase())
      && terms.equipment.toLowerCase() !== actualEquipment.toLowerCase()) {
      addReason(reasons, 'EQUIPMENT_MISMATCH', 'HARD_FAIL', 'EQUIPMENT', 'Registered asset equipment does not match listing requirement.', {
        required: terms.equipment,
        actual: actualEquipment,
      });
    } else {
      addReason(reasons, 'EQUIPMENT_MATCHED', 'PASS', 'EQUIPMENT', 'Equipment requirement matched.');
    }
  }

  // 7. Temperature requirement: separate reefer presence from verified min/max operating temperature range
  if (terms.temperatureC !== null) {
    if (isReeferCapable(vehicle, trailer)) {
      const minT = trailer?.reeferMinTempC ?? vehicle.reeferMinTempC ?? null;
      const maxT = trailer?.reeferMaxTempC ?? vehicle.reeferMaxTempC ?? null;
      if (minT !== null && maxT !== null) {
        if (terms.temperatureC < minT || terms.temperatureC > maxT) {
          addReason(reasons, 'TEMPERATURE_OUT_OF_RANGE', 'HARD_FAIL', 'TEMPERATURE', 'Required cargo temperature falls outside verified reefer operating range.', {
            requiredC: terms.temperatureC,
            minC: minT,
            maxC: maxT,
          });
        } else {
          addReason(reasons, 'TEMPERATURE_RANGE_VERIFIED', 'PASS', 'TEMPERATURE', 'Verified reefer temperature range covers required cargo temperature.', {
            requiredC: terms.temperatureC,
            minC: minT,
            maxC: maxT,
          });
        }
      } else {
        missingFields.push('temperatureRange');
        addReason(reasons, 'TEMPERATURE_RANGE_UNVERIFIED', 'MISSING_DATA', 'TEMPERATURE', 'Reefer unit is present, but verified min/max temperature range is unrecorded.', {
          requiredC: terms.temperatureC,
        });
      }
    } else if (actualTrailerKind !== null || actualEquipment !== null) {
      addReason(reasons, 'TEMPERATURE_INCOMPATIBLE', 'HARD_FAIL', 'TEMPERATURE', 'Temperature-controlled load requires reefer equipment.');
    } else {
      missingFields.push('temperatureControl');
      addReason(reasons, 'TEMPERATURE_CONTROL_UNKNOWN', 'MISSING_DATA', 'TEMPERATURE', 'Asset refrigeration capability is missing for temperature-controlled cargo.');
    }
  }

  // 8. ADR requirement: separate declared flag vs verified official certificate
  if (terms.adr === true) {
    if (vehicle.adrCertificateExpired === true || driver?.adrCertificateExpired === true) {
      addReason(reasons, 'ADR_CERTIFICATE_EXPIRED', 'HARD_FAIL', 'ADR', 'Uploaded ADR certificate is expired or rejected.');
    } else if (vehicle.adrCertified === false || driver?.adrCertified === false) {
      addReason(reasons, 'ADR_INCOMPATIBLE', 'HARD_FAIL', 'ADR', 'ADR dangerous goods authorization is missing on vehicle or driver.');
    } else if (vehicle.adrVerifiedCertificate === true && driver?.adrVerifiedCertificate === true) {
      addReason(reasons, 'ADR_VERIFIED', 'PASS', 'ADR', 'ADR vehicle and driver certificates recorded.');
    } else if (vehicle.adrCertified === true && driver?.adrCertified === true) {
      missingFields.push('adrCertificateVerification');
      addReason(reasons, 'ADR_CERTIFICATE_UNVERIFIED', 'MISSING_DATA', 'ADR', 'ADR capability is declared, but official ADR certificate verification is missing.');
    } else {
      missingFields.push('adrVerification');
      addReason(reasons, 'ADR_CERTIFICATION_UNVERIFIED', 'MISSING_DATA', 'ADR', 'Vehicle/driver ADR authorization and certificate verification are missing.');
    }
  }

  // 9. Vehicle & Trailer operational base status (MAINTENANCE / OUT_OF_SERVICE always fail)
  if (vehicle.archivedAt !== null || vehicle.status !== 'AVAILABLE') {
    addReason(reasons, 'VEHICLE_UNAVAILABLE', 'HARD_FAIL', 'AVAILABILITY', 'Vehicle is in maintenance, out of service, or archived.', {
      status: vehicle.status,
    });
  } else if (trailer && (trailer.archivedAt !== null || trailer.status !== 'AVAILABLE')) {
    addReason(reasons, 'TRAILER_UNAVAILABLE', 'HARD_FAIL', 'AVAILABILITY', 'Trailer is in maintenance, out of service, or archived.', {
      status: trailer.status,
    });
  } else {
    addReason(reasons, 'VEHICLE_AVAILABLE', 'PASS', 'AVAILABILITY', 'Vehicle and trailer operational maintenance status is active.');
  }

  // 10. Driver status, license expiry, AND license class compatibility
  if (!driver) {
    missingFields.push('driver');
    addReason(reasons, 'DRIVER_UNASSIGNED', 'MISSING_DATA', 'AVAILABILITY', 'No driver selected; availability and license compliance cannot be verified.');
  } else {
    if (driver.archivedAt !== null || driver.status !== 'AVAILABLE') {
      addReason(reasons, 'DRIVER_UNAVAILABLE', 'HARD_FAIL', 'AVAILABILITY', 'Driver is on leave, out of service, or archived.', {
        status: driver.status,
      });
    } else if (driver.shiftWindow?.length && !(Date.parse(driver.shiftWindow[0]) <= pickupStartMs &&
      Date.parse(driver.shiftWindow[1]) >= deliveryEndMs)) {
      addReason(reasons, 'DRIVER_UNAVAILABLE', 'HARD_FAIL', 'AVAILABILITY', 'The shift does not cover pickup through delivery.');
    } else if (driver.licenseDocumentExpired === true) {
      addReason(reasons, 'DRIVER_LICENSE_EXPIRED', 'HARD_FAIL', 'DRIVER_COMPLIANCE', 'Driver license document is expired or rejected.');
    } else if (!driver.licenseExpires) {
      missingFields.push('driverLicenseExpiry');
      addReason(reasons, 'DRIVER_LICENSE_EXPIRY_UNKNOWN', 'MISSING_DATA', 'DRIVER_COMPLIANCE', 'Driver license expiry date is missing.');
    } else {
      const deliveryDateStr = Number.isFinite(deliveryEndMs)
        ? new Intl.DateTimeFormat('sv-SE', {
            timeZone: options.organizationTimeZone ?? 'UTC',
            dateStyle: 'short',
          }).format(new Date(deliveryEndMs))
        : terms.delivery.end.slice(0, 10);
      if (driver.licenseExpires < deliveryDateStr) {
        addReason(reasons, 'DRIVER_LICENSE_EXPIRED', 'HARD_FAIL', 'DRIVER_COMPLIANCE', 'Driver license expires before planned delivery.');
      } else {
        addReason(reasons, 'DRIVER_AVAILABLE', 'PASS', 'AVAILABILITY', 'Driver is active and license expiry date covers delivery.');
      }
    }

    if (vehicle.type !== 'TRAILER') {
      const compat = evaluateDriverLicenseCompatibility(driver, vehicle, trailer, terms.weightKg);
      if (compat === 'INCOMPATIBLE') {
        addReason(reasons, 'DRIVER_LICENSE_CLASS_INCOMPATIBLE', 'HARD_FAIL', 'DRIVER_COMPLIANCE', 'Driver license class does not permit operating this vehicle combination.', {
          licenseClass: driver.licenseClass,
          vehicleType: vehicle.type,
          hasTrailer: Boolean(trailer),
        });
      } else if (compat === 'UNVERIFIED') {
        missingFields.push('driverLicenseClass');
        addReason(reasons, 'DRIVER_LICENSE_CLASS_UNVERIFIED', 'MISSING_DATA', 'DRIVER_COMPLIANCE', 'Country/category license rule could not be fully verified for this driver class.', {
          licenseClass: driver.licenseClass,
        });
      } else {
        addReason(reasons, 'DRIVER_LICENSE_CLASS_COMPATIBLE', 'PASS', 'DRIVER_COMPLIANCE', 'Driver license class matches vehicle combination (national/EU regulatory rules remain subject to final dispatch check).', {
          licenseClass: driver.licenseClass,
        });
      }
    }
  }

  // 11. Time window sanity, overdue delayed active trips, ongoing trip ETA, and half-open [pickupStart, deliveryEnd) overlap
  if (!Number.isFinite(pickupStartMs) || !Number.isFinite(pickupEndMs) || !Number.isFinite(deliveryStartMs)
    || !Number.isFinite(deliveryEndMs) || pickupStartMs >= deliveryEndMs) {
    addReason(reasons, 'INVALID_LISTING_WINDOW', 'HARD_FAIL', 'TIMING', 'Listing pickup and delivery windows are invalid.');
  } else {
    if (options.availableAfterIso) {
      const availMs = Date.parse(options.availableAfterIso);
      if (Number.isFinite(availMs) && pickupEndMs < availMs) {
        addReason(reasons, 'BEFORE_AVAILABLE_TIME', 'HARD_FAIL', 'TIMING', 'Listing pickup window closes before asset expected availability.');
      }
    }

    const activeAssetTrips = openTrips.filter(t => !CLOSED_TRIP_STATUSES.has(t.status));
    const vehicleAssetIds = trailer ? [vehicle.id, trailer.id] : [vehicle.id];
    const assetTripsForVehicle = activeAssetTrips.filter(
      t => vehicleAssetIds.includes(t.vehicleId) || (t.trailerId !== null && vehicleAssetIds.includes(t.trailerId)),
    );
    const assetTripsForDriver = driver
      ? activeAssetTrips.filter(t => t.driverId === driver.id)
      : [];

    const allInvolvedOpenTrips = Array.from(new Map([...assetTripsForVehicle, ...assetTripsForDriver].map(t => [t.id, t])).values());

    // Overdue/delayed check: if an open trip (not DELIVERED and deliveredAt === null) passed its plannedDelivery before nowMs
    const delayedTrip = allInvolvedOpenTrips.find(t => {
      if (t.status === 'DELIVERED' || t.deliveredAt !== null) return false;
      const plannedDelMs = Date.parse(t.plannedDelivery);
      return Number.isFinite(plannedDelMs) && plannedDelMs < nowMs;
    });
    if (delayedTrip) {
      addReason(reasons, 'TRIP_DELAYED_AVAILABILITY_UNVERIFIED', 'HARD_FAIL', 'TIMING', 'Assigned active trip is overdue past planned delivery; future availability cannot be trusted.', {
        delayedTripId: delayedTrip.id,
        plannedDelivery: delayedTrip.plannedDelivery,
      });
    }

    const effectiveTripEndMs = (t: MatchingTripWindow) =>
      t.deliveredAt ? Date.parse(t.deliveredAt) : Date.parse(t.plannedDelivery);

    const vehicleConflict = assetTripsForVehicle.find(t =>
      hasTimeOverlap(pickupStartMs, deliveryEndMs, Date.parse(t.plannedPickup), effectiveTripEndMs(t)),
    );
    if (vehicleConflict) {
      addReason(reasons, 'TRIP_VEHICLE_OVERLAP', 'HARD_FAIL', 'TIMING', 'Vehicle or trailer is assigned to an overlapping open trip.', {
        conflictingTripId: vehicleConflict.id,
      });
    }

    const driverConflict = driver
      ? assetTripsForDriver.find(t =>
          hasTimeOverlap(pickupStartMs, deliveryEndMs, Date.parse(t.plannedPickup), effectiveTripEndMs(t)),
        )
      : undefined;
    if (driverConflict) {
      addReason(reasons, 'TRIP_DRIVER_OVERLAP', 'HARD_FAIL', 'TIMING', 'Driver is assigned to an overlapping open trip.', {
        conflictingTripId: driverConflict.id,
      });
    }

    // Active executing trip (IN_TRANSIT / LOADING / DISPATCHED) with no direct overlap still lacks verified Sprint 09 truck ETA
    const executingNonOverlapping = !vehicleConflict && !driverConflict && !delayedTrip
      ? allInvolvedOpenTrips.find(t => ACTIVE_EXECUTING_STATUSES.has(t.status) && t.deliveredAt === null)
      : undefined;

    if (executingNonOverlapping) {
      missingFields.push('activeTripEta');
      addReason(reasons, 'ACTIVE_TRIP_ETA_UNVERIFIED', 'MISSING_DATA', 'TIMING', 'Asset is currently executing an active trip; future availability relies on planned delivery without live truck ETA.', {
        activeTripId: executingNonOverlapping.id,
        plannedDelivery: executingNonOverlapping.plannedDelivery,
      });
    } else if (!vehicleConflict && !driverConflict && !delayedTrip) {
      addReason(reasons, 'TIMING_NO_CONFLICT', 'PASS', 'TIMING', 'No conflict with scheduled trips (half-open window check).');
    }
  }

  const hasHardFail = reasons.some(r => r.severity === 'HARD_FAIL');
  const hasMissingData = reasons.some(r => r.severity === 'MISSING_DATA');
  const status: EligibilityEvaluationResult['status'] = hasHardFail ? 'INELIGIBLE' : hasMissingData ? 'CONDITIONAL' : 'ELIGIBLE';

  const utilization = effectivePayloadKg !== null && effectivePayloadKg > 0
    ? Math.min(1, terms.weightKg / effectivePayloadKg)
    : null;

  return {
    status,
    reasons,
    effectivePayloadKg,
    tractorPayloadKg,
    trailerPayloadKg,
    technicalMaxCombinationKg,
    effectiveVolumeM3,
    effectivePallets,
    missingFields,
    capacityUtilization: utilization,
  };
}
