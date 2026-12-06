// Example input for a manual run. In daily use, paste your own list into the form instead.
// Format: old URL, expected final URL (one redirect per line).
const map = `old_url, expected_url
http://sixt.de/, https://www.sixt.de/
http://www.sixt.co.uk/, https://www.sixt.co.uk/
https://www.sixt.bg/, https://www.sixt.bg/
https://www.sixt.de/seo-monitor-test-missing-page/, https://www.sixt.de/`;

return [{ json: { map } }];
