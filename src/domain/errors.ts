export class AppError extends Error {
  statusCode: number;
  code?: string;

  constructor(message: string, statusCode: number, code?: string) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    if (code !== undefined) {
      this.code = code;
    }
  }
}

export class BookingError extends AppError {
  constructor(message: string, statusCode: number, code?: string) {
    super(message, statusCode, code);
    this.name = "BookingError";
  }
}

export class EventError extends AppError {
  constructor(message: string, statusCode: number, code?: string) {
    super(message, statusCode, code);
    this.name = "EventError";
  }
}

export class CategoryError extends AppError {
  constructor(message: string, statusCode: number, code?: string) {
    super(message, statusCode, code);
    this.name = "CategoryError";
  }
}

export class OrganizerError extends AppError {
  constructor(message: string, statusCode: number, code?: string) {
    super(message, statusCode, code);
    this.name = "OrganizerError";
  }
}

export class UnauthorizedError extends AppError {
  constructor(message: string, code?: string) {
    super(message, 401, code);
    this.name = "UnauthorizedError";
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code?: string) {
    super(message, 409, code);
    this.name = "ConflictError";
  }
}
