import type { ApiError } from "@stylenome/contracts";

export class ApiRequestError extends Error {
  constructor(
    public readonly response: ApiError,
    public readonly status: number,
  ) {
    super(response.message);
  }
}

export function createApiClient(origin: string) {
  return {
    async version(
      signal?: AbortSignal,
    ): Promise<{ version: string; apiVersion: string }> {
      const response = await fetch(
        new URL("/api/v1/version", origin),
        signal ? { signal } : {},
      );
      if (!response.ok)
        throw new ApiRequestError(await response.json(), response.status);
      return response.json();
    },
  };
}
