export const labelColors = [
  { name: 'Red', value: '#ef4444' },
  { name: 'Orange', value: '#f97316' },
  { name: 'Yellow', value: '#eab308' },
  { name: 'Green', value: '#22c55e' },
  { name: 'Teal', value: '#14b8a6' },
  { name: 'Blue', value: '#3b82f6' },
  { name: 'Violet', value: '#8b5cf6' },
  { name: 'Pink', value: '#ec4899' },
];

/** Labels match by lowercase name, as the contract treats `Bug` and `bug` as one label. */
export const labelKey = (name: string) => name.trim().toLowerCase();

/** The palette color the fewest labels use, the first one on a tie, so no color repeats until all are taken. */
export function nextLabelColor(labels: Iterable<{ color: string }>) {
  const uses = new Map(labelColors.map(({ value }) => [value, 0]));
  for (const { color } of labels) {
    const key = color.toLowerCase();
    const count = uses.get(key);
    if (count !== undefined) uses.set(key, count + 1);
  }
  const fewest = Math.min(...uses.values());
  return labelColors.find(({ value }) => uses.get(value) === fewest)!.value;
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
