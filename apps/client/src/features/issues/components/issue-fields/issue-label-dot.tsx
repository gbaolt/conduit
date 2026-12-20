const palette = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
];

/** Labels match by lowercase name, as the contract treats `Bug` and `bug` as one label. */
export const labelKey = (name: string) => name.trim().toLowerCase();

/** The same name always gets the same palette color. */
export function labelColorFor(name: string) {
  let hash = 0;
  for (const char of labelKey(name))
    hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return palette[Math.abs(hash) % palette.length]!;
}

export function IssueLabelDot({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="size-2 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
    />
  );
}
