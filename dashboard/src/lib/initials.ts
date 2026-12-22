/** Up to two initials of a name ("Layla Hassan" → "LH", "101" → "1"), "A" when empty. */
export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'A'
  );
}

/** Short tile text for a room: its number ("Room 101" → "101"), else its initials. */
export function roomBadgeOf(name: string): string {
  const rest = name.replace(/^room\s*/i, '').trim();
  return rest.length > 0 && rest.length <= 4 ? rest.toUpperCase() : initialsOf(name);
}
