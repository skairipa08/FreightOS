import { z } from 'zod';

export const marketplaceVisibilitySchema = z.enum(['TENANT_ONLY', 'VERIFIED_PARTNERS']);
export type MarketplaceVisibility = z.infer<typeof marketplaceVisibilitySchema>;

export const licenseClassSchema = z.enum(['B', 'C', 'CE', 'D', 'ADR_TANK', 'ADR_DRY']);

export const driverMarketplaceProfileInputSchema = z.strictObject({
  displayAlias: z.string().trim().min(2).max(60),
  regionCity: z.string().trim().min(2).max(80),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  licenseClasses: z.array(licenseClassSchema).min(1).max(6),
  availableFromDate: z.iso.date(),
  yearsExperience: z.number().int().min(0).max(50),
  consentGranted: z.literal(true),
  visibility: marketplaceVisibilitySchema.default('TENANT_ONLY'),
});
export type DriverMarketplaceProfileInput = z.infer<typeof driverMarketplaceProfileInputSchema>;

export interface DriverMarketplaceProfile extends DriverMarketplaceProfileInput {
  id: string;
  organizationId: string;
  publicReleaseGated: true;
  marketplaceScope: 'PILOT_GATED_PRIVATE_ONLY';
  createdAtIso: string;
}

export const driverJobPostingInputSchema = z.strictObject({
  title: z.string().trim().min(3).max(120),
  corridorLabel: z.string().trim().min(2).max(120),
  requiredLicenses: z.array(licenseClassSchema).min(1).max(6),
  visibility: marketplaceVisibilitySchema.default('TENANT_ONLY'),
  expiresAtDate: z.iso.date(),
});
export type DriverJobPostingInput = z.infer<typeof driverJobPostingInputSchema>;

export interface DriverJobPosting extends DriverJobPostingInput {
  id: string;
  organizationId: string;
  status: 'OPEN' | 'CLOSED';
  publicReleaseGated: true;
  automaticHiring: false;
  paymentEnabled: false;
  createdAtIso: string;
}

export const applicationStatusSchema = z.enum(['SUBMITTED', 'REVIEWING', 'SHORTLISTED', 'REJECTED', 'WITHDRAWN']);
export type ApplicationStatus = z.infer<typeof applicationStatusSchema>;

export const driverJobApplicationInputSchema = z.strictObject({
  jobPostingId: z.uuid(),
  driverProfileId: z.uuid(),
  note: z.string().trim().max(400).optional(),
});
export type DriverJobApplicationInput = z.infer<typeof driverJobApplicationInputSchema>;

export interface DriverJobApplication extends DriverJobApplicationInput {
  id: string;
  applicantOrganizationId: string;
  postingOrganizationId: string;
  status: ApplicationStatus;
  createdAtIso: string;
  updatedAtIso: string;
}

export const vehicleRentalInquiryInputSchema = z.strictObject({
  vehicleCategory: z.enum(['TRACTOR', 'SEMI_TRAILER', 'RIGID_TRUCK', 'REEFER_TRAILER', 'LIGHT_COMMERCIAL']),
  regionCity: z.string().trim().min(2).max(80),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  notes: z.string().trim().max(400).optional(),
}).refine(
  v => v.endDate >= v.startDate,
  { message: 'endDate must be on or after startDate' },
);
export type VehicleRentalInquiryInput = z.infer<typeof vehicleRentalInquiryInputSchema>;

export interface VehicleRentalInquiry extends VehicleRentalInquiryInput {
  id: string;
  organizationId: string;
  status: 'INQUIRY_OPEN' | 'REVIEWING' | 'CLOSED';
  paymentEnabled: false;
  publicReleaseGated: true;
  createdAtIso: string;
}
