import { describe, it, expect } from "vitest";
import { app } from "./setup.js";
import { getAccessToken, getAdminToken } from "./helpers.js";

describe("Categories — GET /api/categories", () => {
  it("should list active categories publicly", async () => {
    const response = await app.inject({ method: "GET", url: "/api/categories" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toHaveLength(9);
    expect(body[0]).toEqual(
      expect.objectContaining({ name: "Інше", slug: "other", isActive: true }),
    );
  });

  it("should hide deactivated categories from the public list but show them to admins", async () => {
    const adminToken = await getAdminToken(app);
    await app.inject({
      method: "PATCH",
      url: "/api/categories/test-cat-music",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: false },
    });

    const publicList = await app.inject({ method: "GET", url: "/api/categories" });
    expect(publicList.json()).toHaveLength(8);
    expect(
      publicList.json().some((category: { slug: string }) => category.slug === "music"),
    ).toBe(false);

    const adminList = await app.inject({
      method: "GET",
      url: "/api/categories",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminList.json()).toHaveLength(9);
    const music = adminList
      .json()
      .find((category: { slug: string }) => category.slug === "music");
    expect(music.isActive).toBe(false);
  });
});

describe("Categories — POST /api/categories (admin)", () => {
  it("should create a category as admin", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "POST",
      url: "/api/categories",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "Лекції", slug: "lectures" },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(
      expect.objectContaining({ name: "Лекції", slug: "lectures", isActive: true }),
    );
  });

  it("should reject duplicate name or slug with 409 and stable code", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "POST",
      url: "/api/categories",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "Музика", slug: "music" },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe("CATEGORY_DUPLICATE");
  });

  it("should reject invalid slug with 400", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "POST",
      url: "/api/categories",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "Нова", slug: "Нова Категорія!" },
    });
    expect(response.statusCode).toBe(400);
  });

  it("should reject creation by regular user with 403", async () => {
    const token = await getAccessToken(app);
    const response = await app.inject({
      method: "POST",
      url: "/api/categories",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "Хак", slug: "hack" },
    });
    expect(response.statusCode).toBe(403);
  });

  it("should reject unauthenticated request with 401", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/categories",
      payload: { name: "Хак", slug: "hack" },
    });
    expect(response.statusCode).toBe(401);
  });
});

describe("Categories — PATCH /api/categories/:id (admin)", () => {
  it("should rename a category as admin", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "PATCH",
      url: "/api/categories/test-cat-music",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "Музика та концерти" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().name).toBe("Музика та концерти");
    expect(response.json().slug).toBe("music");
  });

  it("should return 404 for unknown category", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "PATCH",
      url: "/api/categories/non-existent",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "Nope" },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe("Categories — DELETE /api/categories/:id (admin)", () => {
  it("should block delete of a referenced category with 409 and stable code", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "DELETE",
      url: "/api/categories/test-cat-music",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe("CATEGORY_IN_USE");
  });

  it("should delete an unreferenced category", async () => {
    const token = await getAdminToken(app);
    const created = await app.inject({
      method: "POST",
      url: "/api/categories",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "Тимчасова", slug: "temporary" },
    });
    const id = created.json().id as string;

    const response = await app.inject({
      method: "DELETE",
      url: `/api/categories/${id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().message).toBe("Category deleted");
  });

  it("should return 404 for unknown category", async () => {
    const token = await getAdminToken(app);
    const response = await app.inject({
      method: "DELETE",
      url: "/api/categories/non-existent",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(404);
  });
});
