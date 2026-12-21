type PlainObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is PlainObject {
  if (value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) return false;
  if (value instanceof Date) return false;
  const proto = Object.getPrototypeOf(value) as object | null;
  return proto === null || proto === Object.prototype;
}

function stripValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripValues);
  if (isPlainObject(value)) {
    const out: PlainObject = {};
    for (const [key, v] of Object.entries(value)) {
      if (key === "filePath") continue;
      out[key] = stripValues(v);
    }
    return out;
  }
  return value;
}

export function stripFilePaths<T>(value: T): T {
  return stripValues(value) as T;
}

export function maskPassport(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (value.length <= 2) return "*".repeat(value.length);
  return value.slice(0, 1) + "*".repeat(value.length - 3) + value.slice(-2);
}

export interface PassportViewer {
  id: string;
  role: string;
}

export interface PassportRequestLike {
  createdById: string;
  travelRequest: { passportNumber: string | null } | null;
}

export function maskRequestPassport<T extends PassportRequestLike>(
  request: T,
  viewer: PassportViewer
): T {
  if (viewer.role === "ADMIN" || viewer.id === request.createdById) return request;
  const travel = request.travelRequest;
  if (!travel) return request;
  if (!travel.passportNumber) return request;
  return {
    ...request,
    travelRequest: {
      ...travel,
      passportNumber: maskPassport(travel.passportNumber),
    },
  } as T;
}

export function maskRequestsPassport<T extends PassportRequestLike>(
  requests: T[],
  viewer: PassportViewer
): T[] {
  return requests.map((request) => maskRequestPassport(request, viewer));
}