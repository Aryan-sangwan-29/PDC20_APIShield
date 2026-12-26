export function inspectThreat(req) {
  const bodySnippet =
    req.body && typeof req.body === "object"
      ? JSON.stringify(req.body).slice(0, 4000)
      : String(req.body || "").slice(0, 4000);
  const haystack = `${req.originalUrl || ""} ${bodySnippet}`.toLowerCase();

  if (/(\bunion\b\s+\bselect\b|drop\s+table|insert\s+into\s+.*values|xp_cmdshell)/.test(haystack)) {
    return { threatLevel: "critical", reason: "sql_injection_pattern" };
  }
  if (/(<script|javascript:|onerror\s*=|onload\s*=|document\.cookie)/.test(haystack)) {
    return { threatLevel: "high", reason: "xss_payload_detected" };
  }
  if (/(\.\.\/|\.\.\\|\/etc\/passwd|proc\/self\/environ)/.test(haystack)) {
    return { threatLevel: "high", reason: "path_traversal_attempt" };
  }
  return null;
}
