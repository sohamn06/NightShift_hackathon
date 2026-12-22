export function isExpired(now, expiresAt) {
  return now > expiresAt;
}
