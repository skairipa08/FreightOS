// Four complete weeks of confirmed bookings in one direction and currency.
export function laneEstimate(bookings: number, heaviestKg: number | null, availableKg: number | null,
  mean: { toFixed(decimals: number): string } | null) {
  return {
    nextWeek: bookings >= 4 ? bookings / 4 : null,
    suggestedRate: bookings >= 4 && availableKg !== null && heaviestKg !== null && availableKg >= heaviestKg
      ? mean?.toFixed(2) ?? null : null,
  };
}
