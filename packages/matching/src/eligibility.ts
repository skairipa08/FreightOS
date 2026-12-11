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
    addReason(reasons, 'OWN_LISTING', 'HARD_FAIL', 'ACCESS', 'Şirketin kendi ilanı taşıyıcı önerisi olarak eşleştirilemez.');
  } else if (listing.recipientId !== null && listing.recipientId !== options.organizationId) {
    addReason(reasons, 'UNAUTHORIZED_DIRECT_REQUEST', 'HARD_FAIL', 'ACCESS', 'Doğrudan talep başka bir taşıyıcı kuruluşa yönlendirilmiştir.');
  } else {
    addReason(reasons, 'ACCESS_ALLOWED', 'PASS', 'ACCESS', 'İlan erişim yetkisi doğrulandı.');
  }

  // 2. Listing active & open
  if (listing.status !== 'PUBLISHED') {
    addReason(reasons, 'LISTING_NOT_PUBLISHED', 'HARD_FAIL', 'LISTING_STATUS', 'İlan yayında değil.', { status: listing.status });
  } else if (!Number.isFinite(deadlineMs) || deadlineMs <= nowMs) {
    addReason(reasons, 'LISTING_EXPIRED', 'HARD_FAIL', 'LISTING_STATUS', 'İlanın teklif son tarihi geçmiş.');
  } else {
    addReason(reasons, 'LISTING_OPEN', 'PASS', 'LISTING_STATUS', 'İlan aktif ve teklif verilebilir durumda.');
  }

  // 3. Vehicle & trailer combination rules
  if (vehicle.type === 'TRAILER') {
    addReason(reasons, 'MOTOR_VEHICLE_REQUIRED', 'HARD_FAIL', 'VEHICLE_TYPE', 'Ana araç olarak çekici, rijit kamyon veya hafif ticari araç seçilmelidir.');
  } else if (vehicle.type === 'TRACTOR' && !trailer) {
    addReason(reasons, 'TRAILER_REQUIRED_FOR_TRACTOR', 'HARD_FAIL', 'TRAILER', 'Çekici için uyumlu bir dorse seçilmelidir.');
  } else if (vehicle.type !== 'TRACTOR' && trailer) {
    addReason(reasons, 'TRAILER_NOT_ALLOWED_FOR_UNIT', 'HARD_FAIL', 'TRAILER', 'Rijit kamyon veya hafif ticari araç ile ayrı dorse kombinasyonu desteklenmiyor.');
  } else if (trailer && trailer.type !== 'TRAILER') {
    addReason(reasons, 'INVALID_TRAILER_ASSET', 'HARD_FAIL', 'TRAILER', 'Seçilen ek birim dorse tipinde değil.');
  }

  if (terms.vehicleType && terms.vehicleType !== vehicle.type) {
    addReason(reasons, 'VEHICLE_TYPE_MISMATCH', 'HARD_FAIL', 'VEHICLE_TYPE', 'Araç kategorisi ilanın talep ettiği araç tipiyle uyuşmuyor.', {
      required: terms.vehicleType,
      actual: vehicle.type,
    });
  } else if (vehicle.type !== 'TRAILER') {
    addReason(reasons, 'VEHICLE_TYPE_MATCHED', 'PASS', 'VEHICLE_TYPE', 'Araç kategorisi ilan gereksinimiyle uyumlu.');
  }

  // 4. Trailer kind requirement
  const actualTrailerKind = inferTrailerKind(trailer);
  if (terms.trailerKind) {
    if (!trailer && vehicle.type === 'TRACTOR') {
      addReason(reasons, 'TRAILER_KIND_MISSING_UNIT', 'HARD_FAIL', 'TRAILER', 'İlan belirli dorse tipi gerektiriyor ancak dorse atanmadı.');
    } else if (trailer) {
      if (actualTrailerKind === null) {
        missingFields.push('trailerKind');
        addReason(reasons, 'TRAILER_KIND_UNKNOWN', 'MISSING_DATA', 'TRAILER', 'Dorse tipi kayıtlı değil; uygunluk koşullu.', {
          required: terms.trailerKind,
        });
      } else if (actualTrailerKind !== terms.trailerKind) {
        addReason(reasons, 'TRAILER_KIND_MISMATCH', 'HARD_FAIL', 'TRAILER', 'Dorse tipi ilan gereksinimiyle uyuşmuyor.', {
          required: terms.trailerKind,
          actual: actualTrailerKind,
        });
      } else {
        addReason(reasons, 'TRAILER_KIND_MATCHED', 'PASS', 'TRAILER', 'Dorse tipi ilanla uyumlu.');
      }
    } else if (!trailer && vehicle.type !== 'TRACTOR') {
      addReason(reasons, 'TRAILER_KIND_NOT_TRACTOR', 'HARD_FAIL', 'TRAILER', 'İlan dorse tipi gerektiriyor; seçilen araç dorse çekmiyor.', {
        required: terms.trailerKind,
      });
    }
  }

  // 5. Capacity: weight, volume, pallets (unknown NEVER means unlimited)
  const carryingUnit = trailer ?? vehicle;
  const effectivePayloadKg =
    trailer && vehicle.payloadKg !== null && trailer.payloadKg !== null
      ? Math.min(vehicle.payloadKg, trailer.payloadKg)
      : carryingUnit.payloadKg;

  if ((vehicle.payloadKg !== null && vehicle.payloadKg < terms.weightKg) || (effectivePayloadKg !== null && effectivePayloadKg < terms.weightKg)) {
    addReason(reasons, 'PAYLOAD_CAPACITY_EXCEEDED', 'HARD_FAIL', 'CAPACITY', 'Yük ağırlığı aracın/dorsenin kayıtlı taşıma kapasitesini aşıyor.', {
      requiredKg: terms.weightKg,
      effectivePayloadKg: effectivePayloadKg ?? vehicle.payloadKg,
    });
  } else if (effectivePayloadKg === null) {
    missingFields.push('payloadKg');
    addReason(reasons, 'PAYLOAD_UNKNOWN', 'MISSING_DATA', 'CAPACITY', 'Taşıma kapasitesi (kg) kayıtlı değil; bilinmeyen kapasite sınırsız kabul edilmez.');
  } else {
    addReason(reasons, 'PAYLOAD_CAPACITY_OK', 'PASS', 'CAPACITY', 'Ağırlık kapasitesi yük için yeterli.', {
      requiredKg: terms.weightKg,
      effectivePayloadKg,
    });
  }

  const effectiveVolumeM3 = carryingUnit.volumeM3;
  if (terms.volumeM3 !== null) {
    if (effectiveVolumeM3 === null) {
      missingFields.push('volumeM3');
      addReason(reasons, 'VOLUME_UNKNOWN', 'MISSING_DATA', 'CAPACITY', 'İlan hacim gerektiriyor ancak aracın/dorsenin hacim (m³) verisi eksik.');
    } else if (effectiveVolumeM3 < terms.volumeM3) {
      addReason(reasons, 'VOLUME_CAPACITY_EXCEEDED', 'HARD_FAIL', 'CAPACITY', 'Yük hacmi kayıtlı m³ kapasitesini aşıyor.', {
        requiredM3: terms.volumeM3,
        actualM3: effectiveVolumeM3,
      });
    } else {
      addReason(reasons, 'VOLUME_CAPACITY_OK', 'PASS', 'CAPACITY', 'Hacim kapasitesi yeterli.');
    }
  }

  const effectivePallets = carryingUnit.pallets;
  if (terms.pallets !== null) {
    if (effectivePallets === null) {
      missingFields.push('pallets');
      addReason(reasons, 'PALLETS_UNKNOWN', 'MISSING_DATA', 'CAPACITY', 'İlan palet kapasitesi gerektiriyor ancak araç/dorse palet verisi eksik.');
    } else if (effectivePallets < terms.pallets) {
      addReason(reasons, 'PALLET_CAPACITY_EXCEEDED', 'HARD_FAIL', 'CAPACITY', 'Yük palet sayısı kayıtlı palet kapasitesini aşıyor.', {
        requiredPallets: terms.pallets,
        actualPallets: effectivePallets,
      });
    } else {
      addReason(reasons, 'PALLET_CAPACITY_OK', 'PASS', 'CAPACITY', 'Palet kapasitesi yeterli.');
    }
  }

  // 6. Equipment requirement
  const actualEquipment = carryingUnit.equipment?.trim() || vehicle.equipment?.trim() || null;
  if (terms.equipment) {
    if (!actualEquipment) {
      missingFields.push('equipment');
      addReason(reasons, 'EQUIPMENT_UNKNOWN', 'MISSING_DATA', 'EQUIPMENT', 'Ekipman gereksinimi var ancak araç/dorse ekipman bilgisi eksik.');
    } else if (!actualEquipment.toLowerCase().includes(terms.equipment.toLowerCase())
      && terms.equipment.toLowerCase() !== actualEquipment.toLowerCase()) {
      addReason(reasons, 'EQUIPMENT_MISMATCH', 'HARD_FAIL', 'EQUIPMENT', 'Kayıtlı ekipman ilanın ekipman gereksinimiyle uyuşmuyor.', {
        required: terms.equipment,
        actual: actualEquipment,
      });
    } else {
      addReason(reasons, 'EQUIPMENT_MATCHED', 'PASS', 'EQUIPMENT', 'Ekipman gereksinimi karşılandı.');
    }
  }

  // 7. Temperature requirement
  if (terms.temperatureC !== null) {
    if (isReeferCapable(vehicle, trailer)) {
      addReason(reasons, 'TEMPERATURE_REEFER_MATCHED', 'PASS', 'TEMPERATURE', 'Sıcaklık kontrollü taşıma için frigorifik donanım mevcut.');
    } else if (actualTrailerKind !== null || actualEquipment !== null) {
      addReason(reasons, 'TEMPERATURE_INCOMPATIBLE', 'HARD_FAIL', 'TEMPERATURE', 'Sıcaklık kontrollü yük için frigorifik (REEFER) donanım bulunmuyor.');
    } else {
      missingFields.push('temperatureControl');
      addReason(reasons, 'TEMPERATURE_CONTROL_UNKNOWN', 'MISSING_DATA', 'TEMPERATURE', 'Sıcaklık kontrollü yük için araç/dorse soğutma bilgisi eksik.');
    }
  }

  // 8. ADR requirement (never claim verified legal compliance when unverified)
  if (terms.adr === true) {
    if (vehicle.adrCertified === false || driver?.adrCertified === false) {
      addReason(reasons, 'ADR_INCOMPATIBLE', 'HARD_FAIL', 'ADR', 'ADR tehlikeli madde yetkisi araç veya sürücüde mevcut değil.');
    } else if (vehicle.adrCertified === true && driver?.adrCertified === true) {
      addReason(reasons, 'ADR_DECLARED', 'PASS', 'ADR', 'ADR beyanı araç ve sürücüde kayıtlı (tam hukuki belge kontrolü ayrıca doğrulanmalıdır).');
    } else {
      missingFields.push('adrVerification');
      addReason(reasons, 'ADR_CERTIFICATION_UNVERIFIED', 'MISSING_DATA', 'ADR', 'ADR yükü için araç/sürücü ADR belge ve ruhsat doğrulaması eksik.');
    }
  }

  // 9. Vehicle & Trailer status
  if (vehicle.archivedAt !== null || vehicle.status !== 'AVAILABLE') {
    addReason(reasons, 'VEHICLE_UNAVAILABLE', 'HARD_FAIL', 'AVAILABILITY', 'Araç bakımda, hizmet dışı veya arşivlenmiş durumda.', {
      status: vehicle.status,
    });
  } else if (trailer && (trailer.archivedAt !== null || trailer.status !== 'AVAILABLE')) {
    addReason(reasons, 'TRAILER_UNAVAILABLE', 'HARD_FAIL', 'AVAILABILITY', 'Dorse bakımda, hizmet dışı veya arşivlenmiş durumda.', {
      status: trailer.status,
    });
  } else {
    addReason(reasons, 'VEHICLE_AVAILABLE', 'PASS', 'AVAILABILITY', 'Araç ve dorse operasyonel olarak müsait.');
  }

  // 10. Driver status & license expiry
  if (!driver) {
    missingFields.push('driver');
    addReason(reasons, 'DRIVER_UNASSIGNED', 'MISSING_DATA', 'AVAILABILITY', 'Sürücü seçilmedi; sürücü müsaitliği ve ehliyet geçerliliği doğrulanamadı.');
  } else if (driver.archivedAt !== null || driver.status !== 'AVAILABLE') {
    addReason(reasons, 'DRIVER_UNAVAILABLE', 'HARD_FAIL', 'AVAILABILITY', 'Sürücü izinli, hizmet dışı veya arşivlenmiş durumda.', {
      status: driver.status,
    });
  } else if (!driver.licenseExpires) {
    missingFields.push('driverLicenseExpiry');
    addReason(reasons, 'DRIVER_LICENSE_EXPIRY_UNKNOWN', 'MISSING_DATA', 'AVAILABILITY', 'Sürücü ehliyet bitiş tarihi kayıtlı değil.');
  } else {
    const deliveryDateStr = Number.isFinite(deliveryEndMs)
      ? new Intl.DateTimeFormat('sv-SE', {
          timeZone: options.organizationTimeZone ?? 'UTC',
          dateStyle: 'short',
        }).format(new Date(deliveryEndMs))
      : terms.delivery.end.slice(0, 10);
    if (driver.licenseExpires < deliveryDateStr) {
      addReason(reasons, 'DRIVER_LICENSE_EXPIRED', 'HARD_FAIL', 'AVAILABILITY', 'Sürücü ehliyet geçerliliği planlanan teslimattan önce sona eriyor.');
    } else {
      addReason(reasons, 'DRIVER_AVAILABLE', 'PASS', 'AVAILABILITY', 'Sürücü müsait ve ehliyet tarihi geçerli.');
    }
  }

  // 11. Time window sanity & half-open [pickupStart, deliveryEnd) trip overlap check
  if (!Number.isFinite(pickupStartMs) || !Number.isFinite(pickupEndMs) || !Number.isFinite(deliveryStartMs)
    || !Number.isFinite(deliveryEndMs) || pickupStartMs >= deliveryEndMs) {
    addReason(reasons, 'INVALID_LISTING_WINDOW', 'HARD_FAIL', 'TIMING', 'İlan yükleme ve teslimat zaman aralığı tutarsız.');
  } else {
    if (options.availableAfterIso) {
      const availMs = Date.parse(options.availableAfterIso);
      if (Number.isFinite(availMs) && pickupEndMs < availMs) {
        addReason(reasons, 'BEFORE_AVAILABLE_TIME', 'HARD_FAIL', 'TIMING', 'İlan yükleme penceresi beklenen müsaitlik zamanından önce kapanıyor.');
      }
    }

    const activeAssetTrips = openTrips.filter(t => !CLOSED_TRIP_STATUSES.has(t.status));
    const vehicleAssetIds = trailer ? [vehicle.id, trailer.id] : [vehicle.id];
    const vehicleConflict = activeAssetTrips.find(t =>
      (vehicleAssetIds.includes(t.vehicleId) || (t.trailerId !== null && vehicleAssetIds.includes(t.trailerId)))
      && hasTimeOverlap(pickupStartMs, deliveryEndMs, Date.parse(t.plannedPickup), Date.parse(t.plannedDelivery)),
    );
    if (vehicleConflict) {
      addReason(reasons, 'TRIP_VEHICLE_OVERLAP', 'HARD_FAIL', 'TIMING', 'Araç veya dorse bu zaman aralığında başka bir açık sefere atanmış.', {
        conflictingTripId: vehicleConflict.id,
      });
    }

    if (driver) {
      const driverConflict = activeAssetTrips.find(t =>
        t.driverId === driver.id
        && hasTimeOverlap(pickupStartMs, deliveryEndMs, Date.parse(t.plannedPickup), Date.parse(t.plannedDelivery)),
      );
      if (driverConflict) {
        addReason(reasons, 'TRIP_DRIVER_OVERLAP', 'HARD_FAIL', 'TIMING', 'Sürücü bu zaman aralığında başka bir açık sefere atanmış.', {
          conflictingTripId: driverConflict.id,
        });
      }
    }

    if (!vehicleConflict && (!driver || !activeAssetTrips.some(t =>
      t.driverId === driver.id && hasTimeOverlap(pickupStartMs, deliveryEndMs, Date.parse(t.plannedPickup), Date.parse(t.plannedDelivery)),
    ))) {
      addReason(reasons, 'TIMING_NO_CONFLICT', 'PASS', 'TIMING', 'Planlanan seferlerle zaman çakışması yok (yarı açık aralık kontrolü).');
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
    effectiveVolumeM3,
    effectivePallets,
    missingFields,
    capacityUtilization: utilization,
  };
}
