export type Locale = 'tr' | 'en';

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

export interface StageMessage {
  step: string;
  name: string;
  status: string;
  isDemo: boolean;
  detail: string;
}

export interface InteriorPageMessage {
  title: string;
  intro: string;
  status: string;
  kind?: 'platform' | 'solutions' | 'marketplace' | 'fleet' | 'routes' | 'finance';
}
