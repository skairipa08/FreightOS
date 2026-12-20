export interface BrandConfig {
  /** Approved display name. FreightOS is a provisional codename until formal approval. */
  readonly name: string;
  readonly wordmark: string;
  readonly monogram: string;
  readonly monogramAccent: string;
  readonly taglineEn: string;
  readonly taglineTr: string;
  readonly status: 'provisional_codename';
  readonly customAssetsApproved: boolean;
  readonly commission: {
    readonly baseMarketplaceRate: 0;
    readonly labelTr: string;
    readonly labelEn: string;
  };
  readonly tax: {
    readonly labelTr: string;
    readonly labelEn: string;
  };
}

export const BRAND_CONFIG: BrandConfig = {
  name: 'FreightOS',
  wordmark: 'FREIGHTOS',
  monogram: 'F',
  monogramAccent: '.',
  taglineEn: 'EUROPEAN ROAD FREIGHT',
  taglineTr: 'AVRUPA KARAYOLU YÜK',
  status: 'provisional_codename',
  customAssetsApproved: false,
  commission: {
    baseMarketplaceRate: 0,
    labelTr: 'Temel pazaryeri komisyonsuz',
    labelEn: 'Base marketplace commission-free',
  },
  tax: {
    labelTr: 'KDV hariç',
    labelEn: 'Excluding VAT',
  },
} as const;
