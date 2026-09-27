import { prisma } from "../lib/prisma.js";
import type { Role } from "../types/responses.js";

export interface UserLoginRecord {
  id: string;
  email: string;
  password: string;
  name: string;
  role: Role;
}

export interface UserRoleRecord {
  id: string;
  role: Role;
}

export interface UserProfileRecord {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: Date;
}

export interface UserPublicRecord {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface UserRepository {
  findByEmail(email: string): Promise<UserLoginRecord | null>;
  findRoleById(id: string): Promise<UserRoleRecord | null>;
  findProfileById(id: string): Promise<UserProfileRecord | null>;
  create(data: {
    email: string;
    password: string;
    name: string;
  }): Promise<UserPublicRecord>;
}

export class PrismaUserRepository implements UserRepository {
  async findByEmail(email: string): Promise<UserLoginRecord | null> {
    const user = await prisma.user.findUnique({
      where: { email },
    });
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
    const user = await prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true },
    });
    if (!user) return null;
    return { id: user.id, role: user.role };
  }

  async findProfileById(id: string): Promise<UserProfileRecord | null> {
    const user = await prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, name: true, role: true, createdAt: true },
    });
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
    const user = await prisma.user.create({
      data: {
        email: data.email,
        password: data.password,
        name: data.name,
      },
      select: { id: true, email: true, name: true, role: true },
    });
    return user;
  }
}
