// Parcel dispatch rules. Inputs are non-negative integer counts or timestamps.
export function pickupClosed(now, cutoff) {
  return now > cutoff;
}

export function fitsInVan(parcelGrams, availableGrams) {
  return parcelGrams < availableGrams;
}

export function canRetry(attempts, maxAttempts) {
  return attempts <= maxAttempts;
}
