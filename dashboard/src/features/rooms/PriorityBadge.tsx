import { Badge, type BadgeTone } from '../../components/ui/Badge';
import type { RoomPriority } from '../../lib/api';
import { useT, type MessageKey } from '../../lib/i18n';

const PRIORITY: Record<RoomPriority, { label: MessageKey; tone: BadgeTone }> = {
  high: { label: 'priority.high', tone: 'danger' },
  medium: { label: 'priority.medium', tone: 'warning' },
  low: { label: 'priority.low', tone: 'success' },
};

export function PriorityBadge({ priority }: { priority: RoomPriority | undefined }) {
  const { t } = useT();
  if (!priority) return <span className="text-xs text-ink-muted">—</span>;
  const { label, tone } = PRIORITY[priority];
  return (
    <Badge tone={tone}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {t(label)}
    </Badge>
  );
}
