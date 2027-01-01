/** A cheap eligibility check for the optional local scan. Never follow an image URL. */
export function isMailImage(mime?: string, name?: string | null): boolean {
  return /^image\/(?:png|jpe?g)$/i.test(mime ?? '') || /\.jpe?g$|\.png$/i.test(name ?? '');
}

export function hasInlineImage(html: string | null | undefined): boolean {
  return Boolean(html && /data:image\/(?:png|jpe?g);base64,/i.test(html));
}
