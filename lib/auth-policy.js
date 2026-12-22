export function adminEmails(env = process.env) {
  return new Set([
    ...(env.ADMIN_EMAILS || "").split(","),
    env.EMERGENCY_ADMIN_EMAIL || ""
  ].map(email => String(email).trim().toLowerCase()).filter(Boolean));
}

export function isAdminEmail(email, env = process.env) {
  return adminEmails(env).has(String(email || "").trim().toLowerCase());
}

