import type {
  CmrLegalValidityStatus,
  CmrLifecycleStatus,
  CmrParticulars,
  CmrPartyInfo,
  EcmrLegalEvaluation,
  SignatureMethod,
  SignerPartyRole,
} from '@freightos/contracts';

/**
 * UNECE Additional Protocol to the CMR concerning the Electronic Consignment Note (e-CMR).
 * Treaty ref: UNTC XI-B-11-b (snapshot 2026-12-11, static reference — NOT live UNTC polling).
 */
export const UNECE_ECMR_TREATY_REF = 'UNTC_XI_B_11_b' as const;
export const UNECE_ECMR_SNAPSHOT_DATE = '2026-12-11' as const;

export const UNECE_ECMR_CONTRACTING_PARTIES: ReadonlySet<string> = new Set([
  'AL', // Albania
  'AZ', // Azerbaijan
  'BE', // Belgium
  'BG', // Bulgaria
  'BY', // Belarus
  'CH', // Switzerland
  'CZ', // Czechia
  'DE', // Germany
  'DK', // Denmark
  'EE', // Estonia
  'ES', // Spain
  'FI', // Finland
  'FR', // France
  'GB', // United Kingdom
  'GE', // Georgia
  'GR', // Greece
  'HU', // Hungary
  'IR', // Iran
  'IT', // Italy
  'KG', // Kyrgyzstan
  'KZ', // Kazakhstan
  'LT', // Lithuania
  'LU', // Luxembourg
  'LV', // Latvia
  'MD', // Moldova
  'NL', // Netherlands
  'NO', // Norway
  'OM', // Oman
  'PL', // Poland
  'PT', // Portugal
  'RO', // Romania
  'RU', // Russian Federation
  'SE', // Sweden
  'SI', // Slovenia
  'SK', // Slovakia
  'TJ', // Tajikistan
  'TM', // Turkmenistan
  'TR', // Türkiye
  'UA', // Ukraine
  'UZ', // Uzbekistan
]);

export function isUneceEcmrContractingParty(countryCode: string | null | undefined): boolean {
  if (!countryCode) return false;
  return UNECE_ECMR_CONTRACTING_PARTIES.has(countryCode.trim().toUpperCase());
}

function isPartyComplete(party: CmrPartyInfo): boolean {
  return (
    party.name.trim().length > 0
    && party.address.trim().length > 0
    && party.city.trim().length > 0
    && party.country.trim().length === 2
  );
}

export interface Art6ValidationResult {
  valid: boolean;
  missingMandatory: string[];
  missingConditional: string[];
  warnings: string[];
}

/**
 * Validates UNECE CMR Convention Article 6(1) (11 mandatory particulars a-k)
 * and Article 6(2) conditional particulars.
 */
export function validateCmrArt6Particulars(particulars: CmrParticulars): Art6ValidationResult {
  const missingMandatory: string[] = [];
  const missingConditional: string[] = [];
  const warnings: string[] = [];

  // Art. 6(1)(a): Date and place at which consignment note is made out
  if (!particulars.placeOfIssue.trim()) missingMandatory.push('ART6_1A_PLACE_OF_ISSUE');
  if (!particulars.dateOfIssue.trim()) missingMandatory.push('ART6_1A_DATE_OF_ISSUE');

  // Art. 6(1)(b): Name and address of the sender (consignor)
  if (!isPartyComplete(particulars.consignor)) missingMandatory.push('ART6_1B_CONSIGNOR');

  // Art. 6(1)(c): Name and address of the carrier
  if (!isPartyComplete(particulars.carrier)) missingMandatory.push('ART6_1C_CARRIER');

  // Art. 6(1)(d): Place and date of taking over and place designated for delivery
  if (!particulars.placeOfTakingOver.trim()) missingMandatory.push('ART6_1D_PLACE_OF_TAKING_OVER');
  if (!particulars.dateOfTakingOver.trim()) missingMandatory.push('ART6_1D_DATE_OF_TAKING_OVER');
  if (!particulars.placeOfDelivery.trim()) missingMandatory.push('ART6_1D_PLACE_OF_DELIVERY');

  // Art. 6(1)(e): Name and address of the consignee
  if (!isPartyComplete(particulars.consignee)) missingMandatory.push('ART6_1E_CONSIGNEE');

  // Art. 6(1)(f): Nature of goods and method of packing
  if (!particulars.goodsNatureAndMethodOfPacking.trim()) {
    missingMandatory.push('ART6_1F_GOODS_NATURE_AND_PACKING');
  }

  // Art. 6(1)(g): Number of packages and their special marks and numbers
  if (particulars.numberOfPackages === null || particulars.numberOfPackages < 0) {
    missingMandatory.push('ART6_1G_NUMBER_OF_PACKAGES');
  }
  if (!particulars.marksAndNumbers.trim()) {
    missingMandatory.push('ART6_1G_MARKS_AND_NUMBERS');
  }

  // Art. 6(1)(h): Gross weight of goods or quantity otherwise expressed
  if (particulars.grossWeightKg === null || particulars.grossWeightKg <= 0) {
    missingMandatory.push('ART6_1H_GROSS_WEIGHT_KG');
  }

  // Art. 6(1)(i): Charges relating to carriage
  if (!particulars.carrierChargesAndTerms.trim()) {
    missingMandatory.push('ART6_1I_CARRIER_CHARGES_AND_TERMS');
  }

  // Art. 6(1)(j): Requisite instructions for Customs and other formalities
  if (!particulars.customsAndFormalitiesInstructions.trim()) {
    missingMandatory.push('ART6_1J_CUSTOMS_INSTRUCTIONS');
  }

  // Art. 6(1)(k): Statement that carriage is subject to CMR Convention
  if (!particulars.cmrConventionParamountStatement) {
    missingMandatory.push('ART6_1K_CMR_PARAMOUNT_CLAUSE');
  }

  // Art. 6(2) Conditional particulars
  if (particulars.dangerousGoods.isDangerousGoods) {
    if (!particulars.dangerousGoods.adrClass?.trim() || !particulars.dangerousGoods.unNumber?.trim()) {
      missingConditional.push('ART6_2_DANGEROUS_GOODS_ADR_CLASS_AND_UN');
    }
  }
  if (particulars.cashOnDeliveryAmount !== null && !particulars.cashOnDeliveryCurrency) {
    missingConditional.push('ART6_2_COD_CURRENCY');
  }
  if (particulars.declaredValueAmount !== null && !particulars.declaredValueCurrency) {
    missingConditional.push('ART6_2_DECLARED_VALUE_CURRENCY');
  }

  if (particulars.agreedFreightAmount !== null && !particulars.agreedFreightCurrency) {
    warnings.push('AGREED_FREIGHT_CURRENCY_MISSING');
  }

  return {
    valid: missingMandatory.length === 0 && missingConditional.length === 0,
    missingMandatory,
    missingConditional,
    warnings,
  };
}

export const EU_MEMBER_STATES: ReadonlySet<string> = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI',
  'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT',
  'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
]);

export function isEuMemberState(countryCode: string | null | undefined): boolean {
  if (!countryCode) return false;
  return EU_MEMBER_STATES.has(countryCode.trim().toUpperCase());
}

export type Art3SignatureReliability =
  | 'ART3_QUALIFIED_TSP_REQUIRED'
  | 'OPERATIONAL_APPROVAL_ONLY'
  | 'SIMPLE_VISUAL_ONLY'
  | 'UNSIGNED';

export type Art3AuthenticationClass =
  | 'QES_VERIFIED'
  | 'RELIABLE_ELECTRONIC_AUTH_UNVERIFIED'
  | 'INTERNAL_APPROVAL_ONLY'
  | 'SIMPLE_VISUAL_ONLY'
  | 'UNSIGNED';

export function classifySignatureReliability(
  signatures: ReadonlyArray<{ signatureMethod: SignatureMethod }>,
): Art3SignatureReliability {
  if (signatures.length === 0) return 'UNSIGNED';
  if (signatures.every(s => s.signatureMethod === 'QUALIFIED_ESIGNATURE')) {
    return 'ART3_QUALIFIED_TSP_REQUIRED';
  }
  if (signatures.some(s => s.signatureMethod === 'USER_APPROVAL')) {
    return 'OPERATIONAL_APPROVAL_ONLY';
  }
  return 'SIMPLE_VISUAL_ONLY';
}

export function classifyArt3Authentication(
  signatures: ReadonlyArray<{ signatureMethod: SignatureMethod; providerVerificationStatus: string }>,
): Art3AuthenticationClass {
  if (signatures.length === 0) return 'UNSIGNED';
  const allQualified = signatures.every(s => s.signatureMethod === 'QUALIFIED_ESIGNATURE');
  if (allQualified) {
    return signatures.every(s => s.providerVerificationStatus === 'VERIFIED')
      ? 'QES_VERIFIED'
      : 'RELIABLE_ELECTRONIC_AUTH_UNVERIFIED';
  }
  if (signatures.some(s => s.signatureMethod === 'USER_APPROVAL')) {
    return 'INTERNAL_APPROVAL_ONLY';
  }
  return 'SIMPLE_VISUAL_ONLY';
}

export interface EvaluateEcmrLegalStatusInput {
  lifecycleStatus: CmrLifecycleStatus;
  isInternational: boolean;
  originCountry: string;
  destinationCountry: string;
  art5ProcedureAgreed: boolean;
  particulars: CmrParticulars;
  signaturesOnCurrentRevision: ReadonlyArray<{
    signerPartyRole: SignerPartyRole;
    signatureMethod: SignatureMethod;
    providerVerificationStatus: string;
  }>;
}

/**
 * Strictly computes e-CMR legal validity per UNECE Additional Protocol (e-CMR):
 * - Draft/cancelled CMRs are NEVER legally valid e-CMR.
 * - Domestic carriage (origin === destination or !isInternational) is NEVER e-CMR Protocol valid.
 * - Both origin and destination countries must be in UNTC XI-B-11-b snapshot.
 * - Art. 5 mutual procedure agreement must be recorded.
 * - Art. 3(1) reliable electronic signature (presumed via QES verified by accredited TSP) or Art. 3(2)
 *   nationally permitted reliable electronic authentication verified by an external authority is required
 *   for both CONSIGNOR and CARRIER on the current revision. Absent external verification, SIMPLE_DRAWN /
 *   USER_APPROVAL / unverified QES remain operationally usable digital CMRs, NOT legally valid e-CMR.
 * - EU eFTI (Regulation EU 2020/1056) is an EU B2G authority-inspection framework and is NOT an
 *   unconditional legal prerequisite for all UNECE e-CMR consignment notes.
 */
export function evaluateEcmrLegalStatus(input: EvaluateEcmrLegalStatusInput): EcmrLegalEvaluation {
  const originIsContractingParty = isUneceEcmrContractingParty(input.originCountry);
  const destinationIsContractingParty = isUneceEcmrContractingParty(input.destinationCountry);
  const art6Validation = validateCmrArt6Particulars(input.particulars);
  const art3SignatureReliability = classifySignatureReliability(input.signaturesOnCurrentRevision);
  const art3AuthenticationClass = classifyArt3Authentication(input.signaturesOnCurrentRevision);
  const art5ProcedureStatus = input.art5ProcedureAgreed ? 'AGREED' : 'MISSING_MUTUAL_AGREEMENT';
  const touchesEu = isEuMemberState(input.originCountry) || isEuMemberState(input.destinationCountry);
  const eftiClassification = {
    applicableForEuAuthorityInspection: touchesEu,
    mandatoryForEcmrContractValidity: false as const,
    regulatoryScope: touchesEu
      ? ('EU_B2G_AUTHORITY_INSPECTION' as const)
      : ('NON_EU_CORRIDOR_NOT_APPLICABLE' as const),
  };
  const reasons: string[] = [];

  const hasVerifiedArt3Auth = (role: SignerPartyRole) =>
    input.signaturesOnCurrentRevision.some(
      s =>
        s.signerPartyRole === role
        && s.signatureMethod === 'QUALIFIED_ESIGNATURE'
        && s.providerVerificationStatus === 'VERIFIED',
    );

  let legalValidityStatus: CmrLegalValidityStatus;

  if (input.lifecycleStatus === 'DRAFT' || input.lifecycleStatus === 'CANCELLED') {
    legalValidityStatus = 'DRAFT_NOT_VALID';
    reasons.push(`LIFECYCLE_${input.lifecycleStatus}_NOT_VALID`);
  } else if (!input.isInternational || input.originCountry.toUpperCase() === input.destinationCountry.toUpperCase()) {
    legalValidityStatus = 'NOT_LEGALLY_VALID_ECMR_DOMESTIC';
    reasons.push('DOMESTIC_CARRIAGE_OUTSIDE_UNECE_CMR_PROTOCOL');
  } else if (!originIsContractingParty || !destinationIsContractingParty) {
    legalValidityStatus = 'NOT_LEGALLY_VALID_ECMR_UNVERIFIED_COUNTRY';
    if (!originIsContractingParty) reasons.push(`ORIGIN_${input.originCountry.toUpperCase()}_NOT_IN_UNTC_XI_B_11_b`);
    if (!destinationIsContractingParty) reasons.push(`DESTINATION_${input.destinationCountry.toUpperCase()}_NOT_IN_UNTC_XI_B_11_b`);
  } else if (!input.art5ProcedureAgreed) {
    legalValidityStatus = 'NOT_LEGALLY_VALID_ECMR_MISSING_ART5_AGREEMENT';
    reasons.push('ECMR_ART5_MUTUAL_PROCEDURE_AGREEMENT_REQUIRED');
  } else if (!hasVerifiedArt3Auth('CONSIGNOR') || !hasVerifiedArt3Auth('CARRIER')) {
    legalValidityStatus = 'NOT_LEGALLY_VALID_ECMR_UNQUALIFIED_SIGNATURE';
    reasons.push('ECMR_ART3_VERIFIED_RELIABLE_AUTH_OR_QES_REQUIRED_BLOCKED_EXTERNAL_PROVIDER');
  } else if (!art6Validation.valid) {
    legalValidityStatus = 'DIGITAL_CMR_OPERATIONAL_ONLY';
    reasons.push('ART6_PARTICULARS_INCOMPLETE');
  } else {
    legalValidityStatus = 'LEGALLY_VALID_ECMR';
    reasons.push('UNECE_ECMR_PROTOCOL_CONDITIONS_SATISFIED');
  }

  return {
    legalValidityStatus,
    treatyRef: UNECE_ECMR_TREATY_REF,
    treatySnapshotDate: UNECE_ECMR_SNAPSHOT_DATE,
    originIsContractingParty,
    destinationIsContractingParty,
    art6Validation,
    art3SignatureReliability,
    art3AuthenticationClass,
    art5ProcedureStatus,
    eftiClassification,
    reasons,
  };
}
