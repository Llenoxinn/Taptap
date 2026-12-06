import { PRIORITY_COLOR, PRIORITY_LABEL } from "../queueLogic.ts";
import { Priority } from "../types.ts";

export function PriorityBadge({ priority }: { priority: Priority }) {
  const color = PRIORITY_COLOR[priority];
  const label = PRIORITY_LABEL[priority];
  return (
    <span className="priority-badge">
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        {priority === 0 && <circle cx="7" cy="7" r="6" fill={color} />}
        {priority === 1 && <polygon points="7,1 13,13 1,13" fill={color} />}
        {priority === 2 && <rect x="2" y="2" width="10" height="10" fill={color} />}
      </svg>
      <span>{label}</span>
    </span>
  );
}
