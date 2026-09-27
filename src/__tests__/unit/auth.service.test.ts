import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("bcryptjs", () => ({
  default: {
    hash: vi.fn(),
    compare: vi.fn(),
  },
}));

const mockJwt = vi.hoisted(() => ({
  generateAccessToken: vi.fn(() => "mock-access-token"),
  generateRefreshToken: vi.fn(() => "mock-refresh-token"),
  verifyRefreshToken: vi.fn(),
}));

vi.mock("../../lib/jwt.js", () => mockJwt);

import { AuthService } from "../../modules/auth/auth.service.js";
import { ConflictError, UnauthorizedError } from "../../domain/errors.js";
import type {
  UserLoginRecord,
  UserProfileRecord,
  UserPublicRecord,
  UserRepository,
  UserRoleRecord,
} from "../../repositories/user.repository.js";
import type { Role } from "../../types/responses.js";
import bcrypt from "bcryptjs";

class FakeUserRepository implements UserRepository {
  users = new Map<string, UserLoginRecord & { createdAt: Date }>();
  findByEmailCalls: string[] = [];
  findRoleByIdCalls: string[] = [];
  createCalls: Array<{ email: string; password: string; name: string }> = [];
  createError: unknown = null;

  seed(user: {
    id: string;
    email: string;
    password: string;
    name: string;
    role: Role;
  }): void {
    this.users.set(user.id, { ...user, createdAt: new Date("2026-01-01T00:00:00Z") });
  }

  async findByEmail(email: string): Promise<UserLoginRecord | null> {
    this.findByEmailCalls.push(email);
    const user = [...this.users.values()].find((candidate) => candidate.email === email);
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      password: user.password,
      name: user.name,
      role: user.role,
    };
  }

  async findRoleById(id: string): Promise<UserRoleRecord | null> {
    this.findRoleByIdCalls.push(id);
    const user = this.users.get(id);
    if (!user) return null;
    return { id: user.id, role: user.role };
  }

  async findProfileById(id: string): Promise<UserProfileRecord | null> {
    const user = this.users.get(id);
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
    };
  }

  async create(data: {
    email: string;
    password: string;
    name: string;
  }): Promise<UserPublicRecord> {
    this.createCalls.push(data);
    if (this.createError) throw this.createError;
    const user = { id: "user-new", ...data, role: "USER" as Role };
    this.users.set(user.id, { ...user, createdAt: new Date() });
    return { id: user.id, email: user.email, name: user.name, role: user.role };
  }
}

const mockBlacklist = {
  blacklist: vi.fn(),
  isBlacklisted: vi.fn(),
};

describe("AuthService", () => {
  let service: AuthService;
  let users: FakeUserRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    users = new FakeUserRepository();
    service = new AuthService(users, mockBlacklist);
  });

  describe("register", () => {
    it("should register a new user successfully", async () => {
      (
        bcrypt.hash as unknown as { mockResolvedValue: (v: string) => void }
      ).mockResolvedValue("hashed-password");

      const result = await service.register({
        email: "new@test.com",
        password: "secret123",
        name: "New",
      });

      expect(result).toEqual({
        id: "user-new",
        email: "new@test.com",
        name: "New",
        role: "USER",
      });
      expect(users.findByEmailCalls).toEqual(["new@test.com"]);
      expect(bcrypt.hash).toHaveBeenCalledWith("secret123", 12);
      expect(users.createCalls).toEqual([
        { email: "new@test.com", password: "hashed-password", name: "New" },
      ]);
    });

    it("should throw ConflictError on duplicate email", async () => {
      users.seed({
        id: "existing",
        email: "dup@test.com",
        password: "hashed",
        name: "Dup",
        role: "USER",
      });

      await expect(
        service.register({ email: "dup@test.com", password: "secret", name: "Dup" }),
      ).rejects.toThrow(ConflictError);
      expect(users.createCalls).toHaveLength(0);
    });

    it("should map Prisma P2002 race on create to ConflictError (409)", async () => {
      (
        bcrypt.hash as unknown as { mockResolvedValue: (v: string) => void }
      ).mockResolvedValue("hashed-password");
      users.createError = { code: "P2002" };

      await expect(
        service.register({ email: "race@test.com", password: "secret123", name: "Race" }),
      ).rejects.toThrow(ConflictError);
    });

    it("should register with minimal valid fields", async () => {
      (
        bcrypt.hash as unknown as { mockResolvedValue: (v: string) => void }
      ).mockResolvedValue("hashed");

      const result = await service.register({
        email: "a@b.co",
        password: "x",
        name: "A",
      });
      expect(result.id).toBe("user-new");
      expect(result.role).toBe("USER");
    });
  });

  describe("login", () => {
    it("should login successfully with valid credentials", async () => {
      users.seed({
        id: "user-1",
        email: "user@test.com",
        password: "hashed-password",
        name: "User",
        role: "USER",
      });
      (
        bcrypt.compare as unknown as { mockResolvedValue: (v: boolean) => void }
      ).mockResolvedValue(true);

      const result = await service.login({ email: "user@test.com", password: "user123" });

      expect(result).toEqual({
        accessToken: "mock-access-token",
        refreshToken: "mock-refresh-token",
        user: { id: "user-1", email: "user@test.com", name: "User", role: "USER" },
      });
    });

    it("should throw UnauthorizedError on wrong password", async () => {
      users.seed({
        id: "user-1",
        email: "user@test.com",
        password: "hashed-password",
        name: "User",
        role: "USER",
      });
      (
        bcrypt.compare as unknown as { mockResolvedValue: (v: boolean) => void }
      ).mockResolvedValue(false);

      await expect(
        service.login({ email: "user@test.com", password: "wrong" }),
      ).rejects.toThrow(UnauthorizedError);
    });

    it("should throw UnauthorizedError on non-existent user", async () => {
      await expect(
        service.login({ email: "nobody@test.com", password: "x" }),
      ).rejects.toThrow(UnauthorizedError);
    });
  });

  describe("refreshToken", () => {
    it("should return a new access token", async () => {
      mockJwt.verifyRefreshToken.mockReturnValue({ id: "user-1", jti: "old-jti" });
      mockBlacklist.isBlacklisted.mockResolvedValue(false);
      users.seed({
        id: "user-1",
        email: "user@test.com",
        password: "hashed",
        name: "User",
        role: "USER",
      });
      mockJwt.generateAccessToken.mockReturnValue("new-access-token");

      const result = await service.refreshToken("valid-refresh-token");
      expect(result).toEqual({ accessToken: "new-access-token" });
    });

    it("should throw UnauthorizedError on invalid refresh token", async () => {
      mockJwt.verifyRefreshToken.mockImplementation(() => {
        throw new Error("bad");
      });
      await expect(service.refreshToken("bad")).rejects.toThrow(UnauthorizedError);
    });

    it("should throw UnauthorizedError when user not found", async () => {
      mockJwt.verifyRefreshToken.mockReturnValue({ id: "missing", jti: "jti" });
      mockBlacklist.isBlacklisted.mockResolvedValue(false);
      await expect(service.refreshToken("token")).rejects.toThrow(UnauthorizedError);
    });

    it("should throw UnauthorizedError when the refresh JTI is blacklisted", async () => {
      mockJwt.verifyRefreshToken.mockReturnValue({ id: "user-1", jti: "revoked-jti" });
      mockBlacklist.isBlacklisted.mockResolvedValue(true);

      await expect(service.refreshToken("revoked-token")).rejects.toThrow(
        UnauthorizedError,
      );
      expect(mockBlacklist.isBlacklisted).toHaveBeenCalledWith("revoked-jti");
      expect(users.findRoleByIdCalls).toHaveLength(0);
    });
  });

  describe("logout", () => {
    it("should blacklist the token", async () => {
      await service.logout("test-jti", 3600);
      expect(mockBlacklist.blacklist).toHaveBeenCalledWith("test-jti", 3600);
    });
  });

  describe("getMe", () => {
    it("should return user profile", async () => {
      users.seed({
        id: "user-1",
        email: "user@test.com",
        password: "hashed",
        name: "User",
        role: "USER",
      });
      users.users.get("user-1")!.createdAt = new Date("2026-01-01T00:00:00Z");

      const result = await service.getMe("user-1");
      expect(result).toEqual({
        id: "user-1",
        email: "user@test.com",
        name: "User",
        role: "USER",
        createdAt: new Date("2026-01-01T00:00:00Z").toISOString(),
      });
    });

    it("should throw UnauthorizedError when user not found", async () => {
      await expect(service.getMe("nobody")).rejects.toThrow(UnauthorizedError);
    });
  });
});
