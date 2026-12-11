import { NextResponse } from "next/server";

export interface ApiErrorBody {
  error: string;
  message: string;
  [key: string]: unknown;
}

export class AppError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    status: number,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function errorResponse(
  code: string,
  message: string,
  status: number,
  extra?: Record<string, unknown>
): NextResponse<ApiErrorBody> {
  return NextResponse.json(
    {
      error: code,
      message,
      ...(extra ?? {}),
    },
    { status }
  );
}

export function handleApiError(err: unknown): NextResponse<ApiErrorBody> {
  if (err instanceof AppError) {
    return errorResponse(err.code, err.message, err.status, err.details);
  }
  console.error("[API Error]", err);
  return errorResponse(
    "internal_error",
    "An unexpected error occurred.",
    500
  );
}
