const regionNames = new Intl.DisplayNames(undefined, { type: "region" });

export function countryName(code: string) {
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

export function formatLocation(loc: {
  city: string | null;
  region: string | null;
  country: string | null;
}) {
  const parts = [loc.city, loc.region, loc.country ? countryName(loc.country) : null];
  return parts.filter(Boolean).join(", ") || "Unknown";
}
