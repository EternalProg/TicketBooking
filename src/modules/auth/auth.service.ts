import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { AuthServiceContract, TokenBlacklist } from "../../types/contracts.js";
import type { UserRepository } from "../../repositories/user.repository.js";
import { ConflictError, UnauthorizedError } from "../../domain/errors.js";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from "../../lib/jwt.js";

export class AuthService implements AuthServiceContract {
  constructor(
    private users: UserRepository,
    private tokenBlacklist: TokenBlacklist,
  ) {}

  async register(data: { email: string; password: string; name: string }) {
    const existing = await this.users.findByEmail(data.email);
    if (existing) {
      throw new ConflictError("Email already in use");
    }

    const hashedPassword = await bcrypt.hash(data.password, 12);

    try {
      const user = await this.users.create({
        email: data.email,
        password: hashedPassword,
        name: data.name,
      });

      return user;
    } catch (err) {
      if (
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        (err as { code?: string }).code === "P2002"
      ) {
        throw new ConflictError("Email already in use");
      }
      throw err;
    }
  }

  async login(data: { email: string; password: string }) {
    const user = await this.users.findByEmail(data.email);
    if (!user) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const valid = await bcrypt.compare(data.password, user.password);
    if (!valid) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const jti = crypto.randomUUID();
    const accessToken = generateAccessToken({
      id: user.id,
      role: user.role,
      jti,
    });
    const refreshToken = generateRefreshToken({ id: user.id, jti });

    return {
      accessToken,
      refreshToken,
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    };
  }

  async refreshToken(refreshToken: string) {
    try {
      const decoded = verifyRefreshToken(refreshToken);

      if (await this.tokenBlacklist.isBlacklisted(decoded.jti)) {
        throw new UnauthorizedError("Invalid or expired refresh token");
      }

      const user = await this.users.findRoleById(decoded.id);
      if (!user) {
        throw new UnauthorizedError("User not found");
      }

      const jti = crypto.randomUUID();
      const accessToken = generateAccessToken({
        id: user.id,
        role: user.role,
        jti,
      });

      return { accessToken };
    } catch (err) {
      if (err instanceof UnauthorizedError) throw err;
      throw new UnauthorizedError("Invalid or expired refresh token");
    }
  }

  async logout(jti: string, ttlSeconds: number): Promise<void> {
    await this.tokenBlacklist.blacklist(jti, ttlSeconds);
  }

  async getMe(userId: string) {
    const user = await this.users.findProfileById(userId);
    if (!user) {
      throw new UnauthorizedError("User not found");
    }
    return { ...user, createdAt: user.createdAt.toISOString() };
  }
}
