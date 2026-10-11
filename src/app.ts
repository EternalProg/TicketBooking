import Fastify from "fastify";
import type { AppDependencies } from "./types/contracts.js";
import { API_PREFIX } from "./config/constants.js";
import { registerCors } from "./plugins/cors.js";
import { registerSwagger } from "./plugins/swagger.js";
import { registerAuth } from "./plugins/auth.js";
import { registerRateLimit } from "./plugins/rate-limit.js";
import { registerHelmet } from "./plugins/helmet.js";
import { registerErrorHandler } from "./plugins/error-handler.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { eventsRoutes } from "./modules/events/events.routes.js";
import { categoriesRoutes } from "./modules/categories/categories.routes.js";
import { bookingsRoutes } from "./modules/bookings/bookings.routes.js";
import { adminRoutes } from "./modules/admin/admin.routes.js";
import { organizerRoutes } from "./modules/organizers/organizer.routes.js";
import { recommendationsRoutes } from "./modules/recommendations/recommendation.routes.js";
import { loggerConfig } from "./lib/logger.js";
import { createAuthenticate } from "./middleware/authenticate.js";
import { createOptionalAuthenticate } from "./middleware/optional-authenticate.js";

export async function buildApp(dependencies: AppDependencies) {
  const app = Fastify({
    logger: loggerConfig,
    bodyLimit: 1048576,
    routerOptions: {
      maxParamLength: 100,
    },
  });

  await registerHelmet(app);
  await registerRateLimit(app);
  await registerCors(app);
  await registerAuth(app);
  await registerSwagger(app);
  registerErrorHandler(app);

  const authenticate = createAuthenticate(dependencies.tokenBlacklist);
  const optionalAuthenticate = createOptionalAuthenticate(dependencies.tokenBlacklist);

  app.get("/health", async () => {
    return dependencies.healthService.getStatus();
  });

  await authRoutes(app, API_PREFIX, dependencies.authService, authenticate);
  await eventsRoutes(
    app,
    API_PREFIX,
    dependencies.eventsService,
    authenticate,
    optionalAuthenticate,
  );
  await categoriesRoutes(
    app,
    API_PREFIX,
    dependencies.categoriesService,
    authenticate,
    optionalAuthenticate,
  );
  await bookingsRoutes(app, API_PREFIX, dependencies.bookingsService, authenticate);
  await recommendationsRoutes(
    app,
    API_PREFIX,
    dependencies.recommendationService,
    authenticate,
  );
  await adminRoutes(app, API_PREFIX, dependencies.adminService, authenticate);
  await organizerRoutes(app, API_PREFIX, dependencies.organizerService, authenticate);

  return app;
}
