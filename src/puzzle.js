// The browser's part of src/ContactGuard.php for sites without this CMS: change it only in ravenomaly-cms and copy it.
// Looks for a number that makes the hash of "form:number" start with enough zero bits.
export async function solvePuzzle(form, bits) {
  const encoder = new TextEncoder();
  for (let first = 0; ; first += 256) {
    const hashes = await Promise.all(Array.from({ length: 256 }, (_, n) => crypto.subtle.digest('SHA-256', encoder.encode(`${form}:${first + n}`))));
    const found = hashes.findIndex((hash) => new DataView(hash).getUint32(0) >>> (32 - bits) === 0);
    if (found >= 0) return first + found;
  }
}
