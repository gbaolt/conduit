import { IconCircleDot } from '@tabler/icons-react';

import { ComponentPickerOption } from '@/components/editor/blocks/plugins/picker/component-picker-option';

/** `/issue`, which hands off to the host's issue picker. */
export function IssueEmbedPickerPlugin({ onSelect }: { onSelect: () => void }) {
  return new ComponentPickerOption('Issue', {
    icon: <IconCircleDot className="size-4" />,
    keywords: ['issue', 'embed', 'task', 'ticket'],
    onSelect,
  });
}
