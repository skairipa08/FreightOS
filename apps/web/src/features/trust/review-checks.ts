export const reviewChecks = {
  carrier: ['Taşıyıcı', 'Ticaret sicili ve unvan', 'Temsil yetkisi', 'Taşıma yetki belgesi ve geçerliliği'],
  shipper: ['Yük veren', 'Ticaret sicili ve unvan', 'Temsil yetkisi'],
  driver: ['Sürücü', 'Kimlik eşleşmesi', 'Ehliyet sınıfı ve geçerliliği', 'Mesleki yeterlilik ve geçerliliği'],
} as const;

export type ReviewKind = keyof typeof reviewChecks;

export function checkedScope(kind: ReviewKind, checked: readonly string[]) {
  const [name, ...required] = reviewChecks[kind];
  return required.every(check => checked.includes(check)) ? [name, ...required].join(' · ') : '';
}
