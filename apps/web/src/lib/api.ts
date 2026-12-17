// The one place the website talks to the API.
// It sends the login cookie with every request, turns the API's standard error
// shape into a simple ApiError, and never shows technical details to visitors.

export class ApiError extends Error {
  readonly status: number;
  readonly messages: string[];
  // The API's short code, such as PHONE_REQUIRED, when it sends one.
  code?: string;

  constructor(status: number, messages: string[]) {
    super(messages[0] ?? "Something went wrong. Please try again.");
    this.name = "ApiError";
    this.status = status;
    this.messages = messages;
  }
}

const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const NETWORK_MESSAGE =
  "We could not reach the server. Check your connection and try again.";
const NOT_CONFIGURED_MESSAGE =
  "The website is not set up to reach the server yet.";
const TOO_MANY_MESSAGE =
  "Too many attempts. Please wait a few minutes and try again.";

// The API always answers errors as { statusCode, error, message, path, timestamp }.
// "message" is a string, or a list of strings for validation problems.
function messagesFromError(status: number, data: unknown): string[] {
  if (status === 429) return [TOO_MANY_MESSAGE];
  if (status >= 500) return [GENERIC_MESSAGE];

  if (typeof data === "object" && data !== null && "message" in data) {
    const message = (data as { message: unknown }).message;
    if (Array.isArray(message)) {
      const texts = message.filter(
        (item): item is string => typeof item === "string",
      );
      if (texts.length > 0) return texts;
    }
    if (typeof message === "string" && message.length > 0) return [message];
  }

  return [GENERIC_MESSAGE];
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
};

export async function apiRequest<T>(
  path: string,
  { method = "GET", body }: RequestOptions = {},
): Promise<T> {
  // Must be written exactly like this so Next.js can fill it in at build time.
  const baseUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!baseUrl) {
    throw new ApiError(0, [NOT_CONFIGURED_MESSAGE]);
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      // Sends and accepts the login cookie.
      credentials: "include",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, [NETWORK_MESSAGE]);
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const failure = new ApiError(response.status, messagesFromError(response.status, data));
    failure.code = (data as { error?: string } | null)?.error;
    throw failure;
  }

  return data as T;
}