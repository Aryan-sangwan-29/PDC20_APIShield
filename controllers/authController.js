import bcrypt from "bcryptjs";
import { signAuthToken } from "../middleware/auth.js";
import { createUser, findUserByEmail, findUserById } from "../db/store.js";

function cookieOpts() {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}

export async function signup(req, res) {
  const { full_name, email, password } = req.body || {};
  if (!full_name || !email || !password || String(password).length < 6) {
    return res.status(400).json({ error: "Full name, valid email, and 6+ char password are required." });
  }
  const hash = await bcrypt.hash(String(password), 10);
  const result = await createUser({ full_name, email, password_hash: hash });
  if (result.conflict) return res.status(409).json({ error: "An account with this email already exists." });
  res.cookie("apishield_token", signAuthToken(result.user), cookieOpts());
  return res.status(201).json({ user: result.user });
}

export async function login(req, res) {
  const { email, password } = req.body || {};
  const user = await findUserByEmail(email);
  if (!user || !(await bcrypt.compare(String(password || ""), user.password_hash))) {
    return res.status(401).json({ error: "Invalid email or password. Use Create User if new." });
  }
  res.cookie("apishield_token", signAuthToken(user), cookieOpts());
  return res.json({ user: { id: user.id, full_name: user.full_name, email: user.email, role: user.role } });
}

export function logout(req, res) {
  res.clearCookie("apishield_token");
  return res.json({ ok: true });
}

export async function me(req, res) {
  const user = await findUserById(req.user.id);
  if (!user) return res.status(401).json({ error: "User not found." });
  return res.json({ user });
}
