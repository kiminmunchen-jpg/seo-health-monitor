// Settings — the markets to watch. Add or remove domains here.
const settings = {
  domains: __DOMAINS__,
  // When to send a Telegram message: 'critical' (only critical changes), 'changes' (any change) or 'always'
  notifyOn: 'critical',
};
return [{ json: { ...settings, runId: new Date().toISOString() } }];
