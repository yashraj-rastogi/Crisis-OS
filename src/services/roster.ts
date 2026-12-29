// Current registrations may change after an incident starts. Preserve reports
// from former members without counting them against the current roster.
export function summarizeRoster(ids: string[], rows: { guestUid: string; status: string }[]) {
  const waiting = new Set(ids);
  const reports = new Map<string, string>();
  for (const row of rows) {
    if (!['safe', 'need_help', 'unable_to_move'].includes(row.status)) continue;
    reports.set(row.guestUid, row.status);
    waiting.delete(row.guestUid);
  }
  const values = [...reports.values()];
  return {
    registered: new Set(ids).size,
    pending: waiting.size,
    total: reports.size,
    safe: values.filter(status => status === 'safe').length,
    needHelp: values.filter(status => status === 'need_help').length,
    unableToMove: values.filter(status => status === 'unable_to_move').length,
  };
}
