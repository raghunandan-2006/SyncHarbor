import "reflect-metadata";
import {
  Catch,
  Controller,
  Get,
  HttpException,
  Module,
  Query,
  ServiceUnavailableException,
  ValidationPipe,
  type ArgumentsHost,
  type ExceptionFilter,
  type INestApplication,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsOptional, Equals } from "class-validator";
import { randomUUID } from "node:crypto";
import { json, type Request, type Response, type NextFunction } from "express";
import helmet from "helmet";
import type { Health, ApiError } from "@syncharbor/contracts";
import { Database } from "./database.js";

import { IdentityController } from "./identity.js";
import { WorkspaceController } from "./workspaces.js";
import { SessionGuard, Throttle, origin } from "./security.js";
import { Collaboration } from "./collaboration.js";
class ProbeQuery {
  @IsOptional() @Equals("json") format?: string;
}
@Controller("health")
export class HealthController {
  constructor(private readonly db: Database) {}
  @Get("live")
  live(@Query() query: ProbeQuery): Health {
    // Nest validates this DTO before entering either handler.
    void query;
    return { status: "live" };
  }
  @Get("ready")
  async ready(@Query() query: ProbeQuery): Promise<Health> {
    void query;
    const available = await this.db.probe().catch(() => false);
    if (!available) throw new ServiceUnavailableException();
    return { status: "ready" };
  }
}

const failures: Record<number, [string, string]> = {
  400: ["BAD_REQUEST", "Malformed request."],
  401: ["AUTH_REQUIRED", "Sign in or check your email and password."],
  403: ["DENIED", "Access denied. Check your password or refresh the page."],
  409: ["CONFLICT", "Registration unavailable. Try signing in."],
  412: ["STALE", "Your profile changed. Reload before saving."],
  428: ["PRECONDITION", "Profile version required."],
  429: ["THROTTLED", "Please wait before trying again."],
  404: ["NOT_FOUND", "Resource unavailable."],
  413: ["TOO_LARGE", "Request too large."],
  422: ["INVALID_FIELDS", "Check request fields."],
  503: ["UNAVAILABLE", "Service unavailable."],
};
@Catch()
class SafeErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const status =
      error instanceof HttpException
        ? error.getStatus()
        : error instanceof Error &&
            "code" in error &&
            [
              "P1000",
              "P1001",
              "P1002",
              "P1017",
              "P2024",
              "ECONNREFUSED",
            ].includes(String(error.code))
          ? 503
          : 500;
    if (status === 429 && !response.hasHeader("Retry-After"))
      response.set("Retry-After", "2");
    if ([401, 403, 404, 409, 429].includes(status))
      console.info(
        JSON.stringify({
          event: status === 429 ? "throttled" : "denied",
          requestId: response.getHeader("X-Request-Id"),
          status,
        }),
      );
    const [code, message] = failures[status] ?? ["INTERNAL", "Request failed."];
    const path = host.switchToHttp().getRequest<Request>().path;
    const workspaceConflict =
      status === 409 &&
      (path.startsWith("/api/v1/workspaces") ||
        path.startsWith("/api/v1/invitations"));
    response.status(status).json({
      code,
      message: workspaceConflict
        ? "Action unavailable. Refresh workspace access."
        : message,
      requestId: String(response.getHeader("X-Request-Id")),
    } satisfies ApiError);
  }
}
@Module({
  controllers: [HealthController, IdentityController, WorkspaceController],
  providers: [Database, SessionGuard, Throttle, Collaboration],
})
export class AppModule {}

export function configure(app: INestApplication) {
  const collaboration = app.get(Collaboration);
  collaboration.attach(app.getHttpServer());
  app.setGlobalPrefix("api/v1");
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = randomUUID();
    res.set({ "X-Request-Id": requestId, "Cache-Control": "no-store" });
    // Log only server-owned identifiers and bounded metadata. URLs can contain secrets.
    res.once("finish", () => {
      console.info(
        JSON.stringify({
          event: "http",
          requestId,
          status: res.statusCode,
          method: req.method,
        }),
      );
      if (req.method !== "GET" && res.statusCode < 400)
        collaboration.invalidate();
    });
    next();
  });
  app.use(
    helmet({
      strictTransportSecurity: origin.startsWith("https://") ? {} : false,
    }),
  );
  app.enableCors({
    origin: [origin],
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE"],
    allowedHeaders: [
      "Accept",
      "Content-Type",
      "X-CSRF-Token",
      "If-Match",
      "X-Session-Id",
    ],
  });
  app.use(json({ limit: "16kb", inflate: false }));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      errorHttpStatusCode: 422,
    }),
  );
  app.useGlobalFilters(new SafeErrors());
  return app;
}
export async function createApp() {
  return configure(
    await NestFactory.create(AppModule, {
      bodyParser: false,
      logger: false,
      abortOnError: false,
    }),
  );
}
